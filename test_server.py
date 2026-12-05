import tempfile
import unittest
import sqlite3
from pathlib import Path
from server import Archive, validate_people


class ArchiveTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.path = Path(self.temp.name) / 'family.sqlite3'
        self.archive = Archive(self.path)

    def tearDown(self):
        self.temp.cleanup()

    def test_original_tree_seeded_once_and_edits_survive_restart(self):
        data = self.archive.read()
        self.assertEqual(len(data['people']), 16)
        self.assertTrue(any(p['name'] == 'Amogh' for p in data['people']))
        data['people'][0]['place'] = 'Pune'
        revision = self.archive.save(data['people'], data['revision'])
        reopened = Archive(self.path).read()
        self.assertEqual(reopened['people'][0]['place'], 'Pune')
        self.assertEqual(reopened['revision'], revision)

    def test_stale_window_cannot_overwrite_changes(self):
        original = self.archive.read()
        self.archive.save([], original['revision'])
        with self.assertRaises(FileExistsError):
            self.archive.save(original['people'], original['revision'])
        self.assertEqual(self.archive.read()['people'], [])
        self.assertEqual(Archive(self.path).read()['people'], [])

    def test_invalid_relationships_do_not_change_database(self):
        original = self.archive.read()
        for people in ([{'id':'a','name':'A','parentId':'missing'}],
                       [{'id':'a','name':'A','parentId':'b'}, {'id':'b','name':'B','parentId':'a'}],
                       [{'id':'a','name':'A'}, {'id':'a','name':'B'}]):
            with self.subTest(people=people), self.assertRaises(ValueError):
                self.archive.save(people, original['revision'])
        self.assertEqual(original, self.archive.read())

    def test_large_tree_and_arbitrary_input_order(self):
        people = [{'id':str(i),'name':f'Person {i}','parentId':'0' if i else None} for i in range(1000)]
        self.assertEqual(len(validate_people(people)), 1000)
        self.archive.save(list(reversed(people)), 1)
        self.assertEqual(len(self.archive.read()['people']), 1000)

    def test_profile_fields_round_trip_and_unknown_status_is_preserved(self):
        data = self.archive.read()
        data['people'][0].update(nickname='Anna', degree='B.Com', gender='male',
            marriedName='Changed Name', spouseName='Partner', inLawFamily='Other family', deceased=True,
            dob='2002-05-12', dod=None)
        data['people'][1]['deceased'] = False
        data['people'][1]['dod'] = '2024-02-29'
        self.archive.save(data['people'], data['revision'])
        saved = Archive(self.path).read()['people']
        self.assertEqual(saved[0], data['people'][0])
        self.assertIs(saved[1]['deceased'], False)
        self.assertEqual(saved[1]['dod'], '2024-02-29')
        self.assertIsNone(saved[2]['deceased'])
        self.assertIsNone(saved[2]['dob'])
        self.assertIsNone(saved[2]['dod'])

    def test_photo_files_round_trip_and_can_be_removed(self):
        self.archive.save([{'id':'person','name':'Person'}], 1)
        image = b'\x89PNG\r\n\x1a\nphoto-data'
        self.archive.save_photo('person', 'image/png', image)
        self.assertEqual(self.archive.read()['photos'], ['person'])
        self.assertEqual(self.archive.read_photo('person'), ('image/png', image))
        with self.assertRaises(ValueError):
            self.archive.save_photo('missing', 'image/png', image)
        with self.assertRaises(ValueError):
            self.archive.save_photo('person', 'image/jpeg', image)
        self.archive.delete_photo('person')
        self.assertEqual(self.archive.read()['photos'], [])
        self.assertIsNone(self.archive.read_photo('person'))

    def test_photo_size_limit_is_10_mb(self):
        self.archive.save([{'id':'person','name':'Person'}], 1)
        limit = 10 * 1024 * 1024
        image = b'\x89PNG\r\n\x1a\n' + b'x' * (limit - 8)
        self.archive.save_photo('person', 'image/png', image)
        self.assertEqual(len(self.archive.read_photo('person')[1]), limit)
        with self.assertRaises(ValueError):
            self.archive.save_photo('person', 'image/png', image + b'x')

    def test_rejects_invalid_birth_or_death_dates(self):
        for fields in ({'dob':'not-a-date'}, {'dod':'2024-02-30'}, {'dob':123}, {'dob':'20240229'}, {'dob':'2024-W09-4'}, {'dob':'1900-02-29'}, {'dod':'0000-01-01'}):
            with self.subTest(fields=fields), self.assertRaises(ValueError):
                validate_people([{'id':'test','name':'Test',**fields}])

    def test_migrates_old_database_without_changing_people_or_revision(self):
        legacy = Path(self.temp.name) / 'legacy.sqlite3'
        with sqlite3.connect(legacy) as db:
            db.executescript('''
                CREATE TABLE metadata (key TEXT PRIMARY KEY, value INTEGER NOT NULL);
                INSERT INTO metadata VALUES ('revision', 7);
                CREATE TABLE people (id TEXT PRIMARY KEY, name TEXT NOT NULL,
                    parent_id TEXT, birth TEXT NOT NULL, place TEXT NOT NULL,
                    notes TEXT NOT NULL, position INTEGER NOT NULL);
                INSERT INTO people VALUES ('ancestor', 'Original ancestor', NULL, '1900', 'Pune', 'Keep this', 0);
            ''')
        migrated = Archive(legacy)
        data = migrated.read()
        self.assertEqual(data['revision'], 7)
        person = data['people'][0]
        self.assertEqual(person['notes'], 'Keep this')
        self.assertEqual(person['birth'], '1900')
        self.assertEqual(person['gender'], 'unknown')
        self.assertIsNone(person['deceased'])
        self.assertIsNone(person['dob'])
        self.assertIsNone(person['dod'])
        migrated.save(data['people'], 7)
        self.assertEqual(len(Archive(legacy).read()['people']), 1)

    def test_adding_older_and_younger_generations_keeps_connections(self):
        people = [{'id':'root','name':'Root'}, {'id':'child','name':'Child','parentId':'root'}]
        self.archive.save(people, 1)
        people[0]['parentId'] = 'older'
        people += [{'id':'older','name':'Older ancestor'}, {'id':'younger','name':'Younger','parentId':'child'}]
        self.archive.save(people, 2)
        saved = {p['id']:p for p in self.archive.read()['people']}
        self.assertEqual(saved['root']['parentId'], 'older')
        self.assertEqual(saved['younger']['parentId'], 'child')

    def test_rejects_invalid_profile_status(self):
        for fields in ({'gender':'invalid'}, {'deceased':'false'}, {'deceased':1}):
            with self.subTest(fields=fields), self.assertRaises(ValueError):
                validate_people([{'id':'test','name':'Test',**fields}])

    def test_linked_spouses_keep_independent_profiles_and_survive_restart(self):
        people = [dict(id='a',name='A',spouseId='b'),
                  dict(id='b',name='B',spouseId='a',nickname='Bee',degree='BE',gender='female',deceased=False),
                  dict(id='child',name='Child',parentId='a')]
        self.archive.save(people, 1)
        saved = Archive(self.path).read()['people']
        self.assertEqual(saved[0]['spouseId'], 'b')
        self.assertEqual(saved[1]['spouseId'], 'a')
        self.assertEqual(saved[1]['degree'], 'BE')
        self.assertEqual(saved[2]['parentId'], 'a')
        for person in saved:
            person['spouseId'] = None
        self.archive.save(saved, 2)
        self.assertEqual(len(self.archive.read()['people']), 3)

    def test_rejects_invalid_spouse_relationships_without_data_loss(self):
        cases = [
            [dict(id='a',name='A',spouseId='a')],
            [dict(id='a',name='A',spouseId='missing')],
            [dict(id='a',name='A',spouseId='b'),dict(id='b',name='B')],
            [dict(id='a',name='A',spouseId='b'),dict(id='b',name='B',spouseId='a',parentId='a')],
        ]
        original = self.archive.read()
        for people in cases:
            with self.subTest(people=people), self.assertRaises(ValueError):
                self.archive.save(people, original['revision'])
        self.assertEqual(original, self.archive.read())


if __name__ == '__main__':
    unittest.main()
