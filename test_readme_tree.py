import unittest
from update_readme_tree import diagram


class ReadmeTreeTests(unittest.TestCase):
    def test_complete_graph_includes_unconnected_people_and_parent_links(self):
        result = diagram([{'id':'a','name':'Ancestor'}, {'id':'b','name':'Child','parentId':'a'}, {'id':'c','name':'Separate branch'}])
        self.assertIn('p0["Ancestor"]', result)
        self.assertIn('p2["Separate branch"]', result)
        self.assertIn('p0 --> p1', result)

    def test_spouse_edge_is_rendered_once_and_names_are_escaped(self):
        result = diagram([{'id':'a','name':'A "Name"','spouseId':'b'}, {'id':'b','name':'B <Name>','spouseId':'a'}])
        self.assertEqual(result.count('---|Spouses|'), 1)
        self.assertIn('&quot;Name&quot;', result)
        self.assertIn('&lt;Name&gt;', result)

    def test_legacy_spouse_and_deceased_are_shown(self):
        result = diagram([{'id':'a','name':'A','spouseName':'Partner','deceased':True}])
        self.assertIn('In memory', result)
        self.assertIn('Partner<br/>Name only', result)


if __name__ == '__main__':
    unittest.main()
