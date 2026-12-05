#!/usr/bin/env python3
"""Import the README diagram using its bundled-snapshot ordering as a stable ID map.

Only fields represented in the diagram are updated. Extra local metadata is retained.
The default is a dry run; --apply creates a backup and saves in one transaction.
"""
import argparse
import html
import json
import re
import sqlite3
import uuid
from contextlib import closing
from datetime import datetime
from pathlib import Path

from server import Archive, ROOT, validate_people
from update_readme_tree import load_people


def parse_diagram(text):
    section = text.split('<!-- family-tree:start -->', 1)[1].split('<!-- family-tree:end -->', 1)[0]
    expected = int(re.search(r'Archive: \*\*(\d+) people\*\*', section)[1])
    nodes, labels = {}, {}
    for match in re.finditer(r'^\s*(p\d+(?:_spouse)?)\["(.*?)"\]\s*$', section, re.M):
        key, label = match.groups()
        if key in labels:
            raise ValueError(f'Duplicate diagram node: {key}')
        labels[key] = label
        if key.endswith('_spouse'):
            continue
        parts = [html.unescape(part).strip() for part in re.split(r'<br\s*/?>', label)]
        fields = {'name': parts[0]}
        if not fields['name']:
            raise ValueError(f'Empty name: {key}')
        for part in parts[1:]:
            if part.startswith('“') and part.endswith('”'):
                fields['nickname'] = part[1:-1]
            elif part.startswith('Now '):
                fields['marriedName'] = part[4:]
            elif part == 'In memory':
                fields['deceased'] = True
            elif part.startswith('Dattak '):
                pass  # Original explanatory adoption note is already retained on the profile.
            else:
                raise ValueError(f'Unsupported label in {key}: {part}')
        nodes[key] = fields
    if len(nodes) != expected or set(nodes) != {f'p{i}' for i in range(expected)}:
        raise ValueError('README person count or numbering is inconsistent.')
    parents = {}
    for parent, child in re.findall(r'^\s*(p\d+) --> (p\d+)\s*$', section, re.M):
        if parent not in nodes or child not in nodes or child in parents:
            raise ValueError('Invalid or duplicate parent relationship.')
        parents[child] = parent
    spouses, name_only = {}, {}
    for left, relation, right in re.findall(r'^\s*(p\d+) ---\|(Spouses|Spouse)\| (p\d+(?:_spouse)?)\s*$', section, re.M):
        if left not in nodes:
            raise ValueError('Unknown spouse record.')
        if relation == 'Spouse' and right.endswith('_spouse'):
            if right not in labels or left in name_only:
                raise ValueError('Invalid name-only spouse note.')
            name_only[left] = html.unescape(re.split(r'<br\s*/?>', labels[right])[0])
        else:
            if right not in nodes or left in spouses or right in spouses:
                raise ValueError('Duplicate or invalid spouse link.')
            spouses[left], spouses[right] = right, left
    if set(name_only) & set(spouses):
        raise ValueError('Both a linked and name-only spouse are recorded.')
    return nodes, parents, spouses, name_only


def merge_readme(text, baseline, current):
    nodes, parents, spouses, name_only = parse_diagram(text)
    current = validate_people(current)
    result = {person['id']: dict(person) for person in current}
    mapping = {}
    for key in nodes:
        index = int(key[1:])
        if index < len(baseline):
            identifier = baseline[index]['id']
            if identifier not in result:
                raise ValueError(f'Baseline person {identifier} is missing locally; manual reconciliation needed.')
        else:
            identifier = 'readme-' + str(uuid.uuid5(uuid.NAMESPACE_URL, 'family-tree/README/' + key))
        mapping[key] = identifier
    added = 0
    for key, fields in nodes.items():
        identifier = mapping[key]
        if identifier not in result:
            result[identifier] = {'id': identifier, 'notes': f'Imported from README family tree ({key}).'}
            added += 1
        person = result[identifier]
        person.update(fields)
        person['parentId'] = mapping.get(parents.get(key))
        person['spouseId'] = mapping.get(spouses.get(key))
        if key in name_only:
            person['spouseName'] = name_only[key]
    merged = validate_people(list(result.values()))
    old = {person['id']: person for person in current}
    changed = sum(person['id'] in old and person != old[person['id']] for person in merged)
    return merged, {'readme_people': len(nodes), 'added': added, 'updated': changed, 'total': len(merged), 'name_only_spouses': len(name_only)}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--db', type=Path, default=ROOT / 'data' / 'family.sqlite3')
    parser.add_argument('--baseline', type=Path, default=ROOT / 'database' / 'family.sqlite3')
    parser.add_argument('--readme', type=Path, default=ROOT / 'README.md')
    parser.add_argument('--apply', action='store_true')
    args = parser.parse_args()
    if not args.db.exists() or not args.baseline.exists():
        parser.error('Both the local database and the bundled baseline must exist.')
    baseline = load_people(argparse.Namespace(db=args.baseline, json=None))
    archive = Archive(args.db)
    current = archive.read()
    merged, summary = merge_readme(args.readme.read_text(encoding='utf-8'), baseline, current['people'])
    if args.apply:
        backup = args.db.with_name('before-readme-sync-' + datetime.now().strftime('%Y%m%d-%H%M%S-%f') + '.sqlite3')
        with closing(sqlite3.connect(args.db)) as source, closing(sqlite3.connect(backup)) as target:
            source.backup(target)
        archive.save(merged, current['revision'])
        summary['backup'] = str(backup)
        summary['saved'] = True
    print(json.dumps(summary, indent=2))


if __name__ == '__main__':
    main()
