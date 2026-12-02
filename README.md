# Kulkarni family archive

## Complete family tree

GitHub renders the complete archive below as a graph. Arrows show the recorded parent-child links; spouse links appear when spouses are added. The diagram includes every person in the selected archive, including separate branches.

<!-- family-tree:start -->
Archive: **61 people**.

```mermaid
flowchart TB
    p0["Ramchandra"]
    p1["KRISHNAJI<br/>“GOPALRAO”"]
    p2["Murlidhar"]
    p3["Bhimrao"]
    p4["Prabhakar"]
    p5["Sudhakar"]
    p6["Kamalakar"]
    p7["ANUJA<br/>“CHAYA”"]
    p8["Ashok"]
    p9["SWETA<br/>“MAYA”"]
    p10["Umesh"]
    p11["Ramesh"]
    p12["Sanjeev"]
    p13["Anil<br/>Dattak from Bhimrao"]
    p14["Amogh"]
    p15["Anagha"]
    p16["ANITA KULKARNI<br/>“SHELU SHRINIVAS KULKARNI”"]
    p17["SHANTABAI KULKARNI<br/>“GUBBI”"]
    p18["ANANT GAJENDRAGADKAR<br/>“GAJENDRAGADKAR”<br/>In memory"]
    p19["RENUKA<br/>“RENU”"]
    p20["KIMAYA KULKARNI<br/>“KIMU”"]
    p21["MILIND R JOSHI<br/>“ACHARYA”"]
    p22["KRISHNAVENI"]
    p23["SUDHARMA"]
    p24["ARCHANA"]
    p25["APURVA"]
    p26["SHRADHHA"]
    p27["BHAKTI"]
    p28["SAMANVIT KURULKAR"]
    p29["( DATTAK ) ANIL MURLIDHAR KULKARNI"]
    p30["ATHARV"]
    p31["VEDIKA"]
    p32["AKSHATA"]
    p33["SHANKAR KURULKAR"]
    p34["SONUBAI"]
    p35["BALAVANTRAO"]
    p36["SUNITA"]
    p37["SAMPADA<br/>“Sony”"]
    p38["BHAKTI<br/>“Mony”"]
    p39["VASANTRAO KULKARNI<br/>In memory"]
    p40["KESHEV<br/>“KALLAPA”<br/>In memory"]
    p41["INDU"]
    p42["MOHAN"]
    p43["MEGHA"]
    p44["KALPANA"]
    p45["MUKUND<br/>“MADAN”"]
    p46["GURUPRASAD INAMDAR"]
    p47["RAGHVENDRA KULKARNI"]
    p48["KAVITA"]
    p49["AARATI"]
    p50["SAMARTH"]
    p51["SADHGURU"]
    p52["KEERTHI"]
    p53["Radhabai<br/>“Baklabai”"]
    p54["Indirabai<br/>In memory"]
    p55["Karthik"]
    p56["Sheelabai<br/>In memory"]
    p57["Geeta"]
    p58["Shruthi"]
    p59["BANASHANKAR<br/>Now MANISHA"]
    p60["ANUSUYA<br/>Now SARITA"]
    p0 ---|Spouses| p34
    p1 ---|Spouses| p53
    p0 --> p3
    p3 ---|Spouses| p17
    p0 --> p4
    p4 ---|Spouses| p54
    p0 --> p5
    p5 ---|Spouses| p56
    p0 --> p6
    p6 ---|Spouses| p57
    p3 --> p7
    p7 ---|Spouses| p18
    p3 --> p8
    p8 ---|Spouses| p16
    p3 --> p9
    p9 ---|Spouses| p33
    p4 --> p10
    p10 ---|Spouses| p49
    p4 --> p11
    p11 ---|Spouses| p48
    p5 --> p12
    p2 --> p13
    p8 --> p14
    p14 ---|Spouses| p19
    p8 --> p15
    p15 ---|Spouses| p21
    p14 --> p20
    p15 --> p22
    p15 --> p23
    p7 --> p24
    p24 ---|Spouses| p46
    p7 --> p25
    p25 ---|Spouses| p47
    p9 --> p26
    p9 --> p27
    p9 --> p28
    p3 --> p29
    p29 ---|Spouses| p32
    p29 --> p30
    p29 --> p31
    p1 --> p35
    p35 ---|Spouses| p36
    p35 --> p37
    p35 --> p38
    p1 --> p39
    p39 ---|Spouses| p41
    p1 --> p40
    p39 --> p42
    p39 --> p43
    p39 --> p44
    p39 --> p45
    p10 --> p50
    p10 --> p51
    p11 --> p52
    p11 --> p55
    p5 --> p58
    p1 --> p59
    p1 --> p60
    classDef member fill:#f0f4e9,stroke:#839773,color:#263f35,rx:8,ry:8
    class p0,p1,p2,p3,p4,p5,p6,p7,p8,p9,p10,p11,p12,p13,p14,p15,p16,p17,p18,p19,p20,p21,p22,p23,p24,p25,p26,p27,p28,p29,p30,p31,p32,p33,p34,p35,p36,p37,p38,p39,p40,p41,p42,p43,p44,p45,p46,p47,p48,p49,p50,p51,p52,p53,p54,p55,p56,p57,p58,p59,p60 member
```
<!-- family-tree:end -->

A local family tree app built with plain HTML, CSS and JavaScript. Includes the people from the October 2022 draw.io tree, light/dark themes, searchable names and nicknames, a collapsible family graph, branch focus, full-screen viewing, profile editing, and JSON backup/restore.

## Run with SQLite

Requires Python 3.9 or newer. No packages, build step, or cloud service needed.

```sh
python3 server.py
```

Open **http://localhost:8000**. A database snapshot is included at `database/family.sqlite3`. On first run, it is copied to `data/family.sqlite3`, which holds your local working data. Existing local databases are preserved. Stop the server with Ctrl+C. To change the port or database location:

```sh
python3 server.py --port 8080 --db /path/to/family.sqlite3
```

The server listens only on this computer. Use **Export backup** for portable JSON copies; **Restore backup** replaces the current tree after confirmation. Keep regular backups. Changes save automatically; a message confirms success. Simultaneous browser windows are protected against overwriting newer database changes; reload a stale window before editing it again.

## Open without a server

Open `index.html` directly in a browser. The app then saves in that browser's local storage. This is separate from SQLite: export a backup and restore it in the server version to transfer changes. Browser storage can be cleared by your browser. No external assets, fonts, or libraries are required by the new app. The preserved original draw.io HTML viewer may require internet access.

## Data and relationships

The original drawing is preserved. It contains 15 names and one unnamed box. Parents inferred from diagram lines/placement are documented in profile notes for review. Anil's original “Dattak from Bhimrao” note is preserved under Murlidhar; adoption is a note rather than a separate relationship type. No birth dates or places were invented.

## Add and edit family members

- Select a person and choose **Edit details**. Only their name is required.
- Record a nickname, degree/education, gender, and deceased status (Yes, No, or Not recorded).
- Expand **Marriage & changed name** for a married name, spouse/partner name, and in-law family name. The original name remains searchable alongside the married name.
- Choose **Add spouse** to create or link a partner. Spouses can have their own nickname, degree, gender, married name and deceased status.
- Choose **Add child** on a profile or the **＋** on a graph card for a younger generation.
- Choose **Add parent** for an older generation. When a parent is already recorded, the new person is inserted between them; review the Parent selection under Family connection & notes to change this.
- The main **Add a person** button also lets you start a separate branch. Connect it later by editing its top person's Parent.
- Use the children count to unfold a branch, **Focus** to view that person's descendants, **Parent branch** to go up, and **↗** for full-screen graph viewing. Escape exits full-screen viewing.
- The **People** table includes gender, degree, married name, spouse/in-law family, and a Deceased column. Search accepts nicknames, married names, degrees, and spouse/in-law names as well as original names.

Birth dates are not shown or requested. Any legacy birth values remain preserved in storage and backups. Gender and deceased status default to Not recorded; the app does not guess these for existing people. Existing SQLite databases upgrade automatically without replacing family records, and older JSON backups remain compatible. A local pre-upgrade safety copy is saved at `data/before-profile-upgrade.sqlite3` for this upgrade.

The current relationship model supports one recorded parent per person. Each person can have one linked spouse/partner profile. Use **Add spouse** on a graph card or profile to create a new profile or link an existing person. Both directions of the relationship are saved together. Spouse details appear in the family card and open the spouse’s own editable profile. Use **Unlink spouse** to disconnect partners without deleting either record. Earlier name-only spouse notes remain preserved and can be expanded into full profiles; in-law family names remain text fields. Roots and branches lay out automatically, and deleting a person preserves their children as independent branches. Backups support up to 10,000 records and 100 generations; very large trees are easier to navigate with search and the people view. This is a local archive, not a multi-user hosted genealogy service.

## Project structure

- `index.html`, `styles.css`, `app.js`: frontend, with no framework or build tools.
- `assets/family-data.js`: original imported data, used to seed new databases.
- `server.py`: standard-library HTTP API and SQLite persistence, indexed parent/name columns, transactions, validation, revision checks.
- `data/`: private database files, excluded from Git and HTTP serving.

## Verify database behavior

```sh
python3 -m unittest -v
```

## Refresh the GitHub tree

The README diagram is a snapshot. After changing family records, regenerate it from your local database and include the updated README in your next commit:

```sh
python3 update_readme_tree.py --db data/family.sqlite3
```

You can also read an exported backup with `--json /path/to/backup.json`, or use `python3 update_readme_tree.py` for the original seed tree. The generator reads the selected source without changing it and preserves the rest of this README. It includes every person, parent-child link and linked spouse. Local app edits alone do not update GitHub; GitHub displays the version that has been pushed.
