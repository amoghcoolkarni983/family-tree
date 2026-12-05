import unittest
from copy import deepcopy
from sync_readme_database import merge_readme, parse_diagram
from server import ROOT

DIAGRAM = '''<!-- family-tree:start -->
Archive: **4 people**.
```mermaid
flowchart TB
    p0["Corrected name<br/>“Nickname”"]
    p1["BHAKTI"]
    p2["BHAKTI<br/>In memory"]
    p3["Older ancestor"]
    p3 --> p0
    p0 --> p1
    p0 ---|Spouses| p2
    p1_spouse["Partner Name<br/>Name only"]
    p1 ---|Spouse| p1_spouse
```
<!-- family-tree:end -->'''


class ReadmeSyncTests(unittest.TestCase):
    def setUp(self):
        self.baseline = [dict(id='existing-a',name='Old name'), dict(id='existing-b',name='BHAKTI',parentId='existing-a')]
        self.current = deepcopy(self.baseline)
        self.current[0].update(notes='Keep this memory',degree='BE',gender='male',dob='2000-02-29')
        self.current[1].update(deceased=False)

    def test_stable_ids_duplicate_names_and_existing_details_are_preserved(self):
        people, summary = merge_readme(DIAGRAM, self.baseline, self.current)
        by_id = {p['id']:p for p in people}
        self.assertEqual(summary['added'], 2)
        self.assertEqual(len(people), 4)
        self.assertEqual(sum(p['name']=='BHAKTI' for p in people), 2)
        person = by_id['existing-a']
        self.assertEqual(person['name'], 'Corrected name')
        self.assertEqual(person['nickname'], 'Nickname')
        self.assertEqual(person['degree'], 'BE')
        self.assertEqual(person['notes'], 'Keep this memory')
        self.assertEqual(person['dob'], '2000-02-29')
        spouse = by_id[person['spouseId']]
        self.assertEqual(spouse['spouseId'], person['id'])
        self.assertIs(spouse['deceased'], True)
        self.assertEqual(spouse['gender'], 'unknown')
        self.assertEqual(by_id[person['parentId']]['name'], 'Older ancestor')
        self.assertIs(by_id['existing-b']['deceased'], False)
        self.assertEqual(by_id['existing-b']['spouseName'], 'Partner Name')

    def test_rerunning_import_does_not_duplicate_people_or_modify_records(self):
        people, _ = merge_readme(DIAGRAM, self.baseline, self.current)
        again, summary = merge_readme(DIAGRAM, self.baseline, people)
        self.assertEqual(again, people)
        self.assertEqual(summary['added'], 0)
        self.assertEqual(summary['updated'], 0)

    def test_inconsistent_readme_is_rejected_before_saving(self):
        with self.assertRaises(ValueError):
            parse_diagram(DIAGRAM.replace('**4 people**', '**5 people**'))
        with self.assertRaises(ValueError):
            merge_readme(DIAGRAM.replace('p3 --> p0', 'p1 --> p0'), self.baseline, self.current)

    def test_current_readme_has_ancestral_and_spouse_relationships(self):
        nodes, parents, spouses, notes = parse_diagram((ROOT/'README.md').read_text(encoding='utf-8'))
        self.assertGreaterEqual(len(nodes), 80)
        by_name = {person['name']: key for key, person in nodes.items()}
        self.assertIn('BHIMAJI', by_name)
        self.assertIn('PUTALABAI', by_name)
        self.assertEqual(parents[by_name['Ramchandra']], by_name['BHIMAJI'])
        self.assertEqual(spouses[by_name['BHIMAJI']], by_name['PUTALABAI'])
        self.assertGreaterEqual(len(notes), 3)


if __name__ == '__main__':
    unittest.main()
