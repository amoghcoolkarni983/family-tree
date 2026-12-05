#!/usr/bin/env python3
"""Refresh the complete GitHub Mermaid diagram in README.md."""
import argparse
import html
import json
import sqlite3
from pathlib import Path

ROOT = Path(__file__).resolve().parent
START = '<!-- family-tree:start -->'
END = '<!-- family-tree:end -->'


def diagram(people):
    identifiers = {person['id']: f'p{index}' for index, person in enumerate(people)}
    lines = ['```mermaid', 'flowchart TB']
    for person in people:
        name = html.escape(person['name'], quote=True).replace('\n', ' ')
        if person.get('nickname'):
            name += '<br/>' + html.escape('“' + person['nickname'] + '”', quote=True).replace('\n', ' ')
        if person.get('marriedName'):
            name += '<br/>Now ' + html.escape(person['marriedName'], quote=True).replace('\n', ' ')
        if person.get('deceased') is True:
            name += '<br/>In memory'
        if person['id'] == '30' and 'Dattak' in person.get('notes', ''):
            name += '<br/>Dattak from Bhimrao'
        lines.append(f'    {identifiers[person["id"]]}["{name}"]')
    linked = set()
    for person in people:
        key = identifiers[person['id']]
        if person.get('parentId') in identifiers:
            lines.append(f'    {identifiers[person["parentId"]]} --> {key}')
        spouse = person.get('spouseId')
        if spouse in identifiers:
            pair = tuple(sorted([person['id'], spouse]))
            if pair not in linked:
                lines.append(f'    {key} ---|Spouses| {identifiers[spouse]}')
                linked.add(pair)
        elif person.get('spouseName'):
            spouse_label = html.escape(person['spouseName'], quote=True).replace('\n', ' ')
            lines.append(f'    {key}_spouse["{spouse_label}<br/>Name only"]')
            lines.append(f'    {key} ---|Spouse| {key}_spouse')
    lines += ['    classDef member fill:#f0f4e9,stroke:#839773,color:#263f35,rx:8,ry:8',
              '    class ' + ','.join(identifiers.values()) + ' member' if identifiers else '', '```']
    return '\n'.join(line for line in lines if line)


def load_people(args):
    if args.db:
        # Read-only connection: never create or migrate a database during documentation generation.
        with sqlite3.connect(args.db.resolve().as_uri() + '?mode=ro', uri=True) as db:
            db.row_factory = sqlite3.Row
            columns = {row[1] for row in db.execute('PRAGMA table_info(people)')}
            people = [dict(row) for row in db.execute('SELECT * FROM people ORDER BY position')]
        for person in people:
            for source, target in [('parent_id','parentId'), ('spouse_id','spouseId'),
                                   ('spouse_name','spouseName'), ('married_name','marriedName'),
                                   ('dob','dob'), ('dod','dod')]:
                person[target] = person.get(source) if source in columns else None
            person['deceased'] = bool(person['deceased']) if person.get('deceased') is not None else None
        return people
    if args.json:
        data = json.loads(args.json.read_text(encoding='utf-8'))
        return data if isinstance(data, list) else data['people']
    source = (ROOT / 'assets' / 'family-data.js').read_text(encoding='utf-8')
    return json.loads(source.split('=', 1)[1].strip().removesuffix(';'))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    sources = parser.add_mutually_exclusive_group()
    sources.add_argument('--db', type=Path, help='Read current local SQLite records (includes local edits).')
    sources.add_argument('--json', type=Path, help='Read an exported JSON backup.')
    args = parser.parse_args()
    people = load_people(args)
    text = (ROOT / 'README.md').read_text(encoding='utf-8')
    section = f'{START}\nArchive: **{len(people)} people**.\n\n{diagram(people)}\n{END}'
    if START in text and END in text:
        before, remainder = text.split(START, 1)
        _, after = remainder.split(END, 1)
        text = before + section + after
    else:
        title, remainder = text.split('\n', 1)
        text = title + '\n\n## Complete family tree\n\n' + section + '\n\n' + remainder.lstrip()
    (ROOT / 'README.md').write_text(text, encoding='utf-8')
    print(f'README family tree refreshed: {len(people)} people.')


if __name__ == '__main__':
    main()
