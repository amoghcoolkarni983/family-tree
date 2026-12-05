#!/usr/bin/env python3
"""Private local family archive. Python standard library only."""
import argparse
import hashlib
import json
import sqlite3
import shutil
import re
import tempfile
from datetime import date
from functools import partial
from contextlib import contextmanager
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote, urlsplit

ROOT = Path(__file__).resolve().parent
MAX_BODY = 8 * 1024 * 1024
MAX_PHOTO = 10 * 1024 * 1024


def validate_people(people):
    if not isinstance(people, list) or len(people) > 10000:
        raise ValueError('Expected a list of up to 10,000 people.')
    clean, ids = [], set()
    for person in people:
        if not isinstance(person, dict):
            raise ValueError('Invalid person.')
        key, name, parent = person.get('id'), person.get('name'), person.get('parentId')
        if not isinstance(key, str) or not key or len(key) > 200 or key in ids:
            raise ValueError('Each person needs a unique ID, at most 200 characters long.')
        if not isinstance(name, str) or not name.strip() or len(name) > 160:
            raise ValueError('Each person needs a name, at most 160 characters long.')
        if parent is not None and not isinstance(parent, str):
            raise ValueError('Invalid parent ID.')
        spouse = person.get('spouseId')
        if spouse is not None and not isinstance(spouse, str):
            raise ValueError('Invalid spouse ID.')
        def nullable_date(field):
            value = person.get(field)
            if value is not None and not isinstance(value, str):
                raise ValueError(f'Invalid {field}.')
            return value or None
        dob = nullable_date('dob')
        dod = nullable_date('dod')
        for field, value in [('dob', dob), ('dod', dod)]:
            if value is not None:
                try:
                    if not re.fullmatch(r'\d{4}-\d{2}-\d{2}', value):
                        raise ValueError()
                    date.fromisoformat(value)
                except (TypeError, ValueError):
                    raise ValueError(f'Invalid {field}.')
        row = dict(id=key, name=name.strip(), parentId=parent or None, spouseId=spouse or None)
        for field, limit in [('birth', 100), ('place', 200), ('notes', 10000), ('nickname', 160), ('degree', 200), ('marriedName', 160), ('spouseName', 160), ('inLawFamily', 200)]:
            value = person.get(field, '')
            if not isinstance(value, str) or len(value) > limit:
                raise ValueError(f'Invalid {field}.')
            row[field] = value
        gender = person.get('gender', 'unknown')
        if gender not in ('unknown', 'male', 'female', 'other'):
            raise ValueError('Invalid gender.')
        deceased = person.get('deceased')
        if deceased is not None and type(deceased) is not bool:
            raise ValueError('Invalid deceased status.')
        row.update(gender=gender, deceased=deceased, dob=dob, dod=dod)
        clean.append(row)
        ids.add(key)
    parents = {p['id']: p['parentId'] for p in clean}
    for key in parents:
        seen, parent = {key}, parents[key]
        while parent:
            if parent not in parents:
                raise ValueError('Parent does not exist.')
            if parent in seen:
                raise ValueError('Family relationships cannot contain a cycle.')
            seen.add(parent)
            if len(seen) > 100:
                raise ValueError('Trees support up to 100 generations.')
            parent = parents[parent]
    by_id = {p['id']: p for p in clean}
    for person in clean:
        spouse = person['spouseId']
        if not spouse:
            continue
        if spouse == person['id'] or spouse not in by_id:
            raise ValueError('Spouse must be another existing person.')
        if by_id[spouse]['spouseId'] != person['id']:
            raise ValueError('Spouse links must be mutual.')
        ancestor = person['parentId']
        while ancestor:
            if ancestor == spouse:
                raise ValueError('A spouse cannot be a parent or ancestor.')
            ancestor = by_id[ancestor]['parentId']
    return clean


class Archive:
    def __init__(self, path):
        self.path = Path(path)
        self.photos_dir = self.path.parent / 'photos'
        with self.connect() as db:
            db.executescript('''
                CREATE TABLE IF NOT EXISTS metadata (key TEXT PRIMARY KEY, value INTEGER NOT NULL);
                CREATE TABLE IF NOT EXISTS people (
                    id TEXT PRIMARY KEY, name TEXT NOT NULL,
                    parent_id TEXT REFERENCES people(id) DEFERRABLE INITIALLY DEFERRED,
                    birth TEXT NOT NULL DEFAULT '', place TEXT NOT NULL DEFAULT '',
                    notes TEXT NOT NULL DEFAULT '', position INTEGER NOT NULL
                );
                CREATE INDEX IF NOT EXISTS people_parent ON people(parent_id);
                CREATE INDEX IF NOT EXISTS people_name ON people(name COLLATE NOCASE);
            ''')
            # Additive migration preserves existing family records and their revision.
            existing = {row[1] for row in db.execute('PRAGMA table_info(people)')}
            for column, definition in {
                'nickname': "TEXT NOT NULL DEFAULT ''", 'degree': "TEXT NOT NULL DEFAULT ''",
                'married_name': "TEXT NOT NULL DEFAULT ''", 'spouse_name': "TEXT NOT NULL DEFAULT ''",
                'in_law_family': "TEXT NOT NULL DEFAULT ''", 'gender': "TEXT NOT NULL DEFAULT 'unknown'",
                'deceased': 'INTEGER DEFAULT NULL',
                'dob': 'TEXT DEFAULT NULL',
                'dod': 'TEXT DEFAULT NULL',
                'spouse_id': 'TEXT REFERENCES people(id) DEFERRABLE INITIALLY DEFERRED'
            }.items():
                if column not in existing:
                    db.execute(f'ALTER TABLE people ADD COLUMN {column} {definition}')
            if not db.execute("SELECT 1 FROM metadata WHERE key='revision'").fetchone():
                source = (ROOT / 'assets' / 'family-data.js').read_text()
                initial = validate_people(json.loads(source.split('=', 1)[1].strip().removesuffix(';')))
                self.insert(db, initial)
                db.execute("INSERT INTO metadata VALUES ('revision', 1)")

    @contextmanager
    def connect(self):
        db = sqlite3.connect(self.path, timeout=10)
        db.execute('PRAGMA foreign_keys=ON')
        db.execute('PRAGMA journal_mode=WAL')
        try:
            with db:
                yield db
        finally:
            db.close()

    @staticmethod
    def insert(db, people):
        columns = ('id', 'name', 'parent_id', 'birth', 'place', 'notes', 'position',
                   'nickname', 'degree', 'married_name', 'spouse_name', 'in_law_family', 'gender', 'deceased', 'spouse_id', 'dob', 'dod')
        updates = ','.join(f'{key}=excluded.{key}' for key in columns[1:])
        changed = ' OR '.join(f'people.{key} IS NOT excluded.{key}' for key in columns[1:])
        sql = f"INSERT INTO people ({','.join(columns)}) VALUES ({','.join('?' for _ in columns)}) ON CONFLICT(id) DO UPDATE SET {updates} WHERE {changed}"
        db.executemany(sql, [
            (p['id'], p['name'], p['parentId'], p['birth'], p['place'], p['notes'], index,
             p['nickname'], p['degree'], p['marriedName'], p['spouseName'], p['inLawFamily'], p['gender'], p['deceased'], p['spouseId'], p['dob'], p['dod'])
            for index, p in enumerate(people)
        ])

    def read(self):
        with self.connect() as db:
            db.execute('BEGIN')
            revision = db.execute("SELECT value FROM metadata WHERE key='revision'").fetchone()[0]
            rows = db.execute('SELECT id,name,parent_id,birth,place,notes,nickname,degree,married_name,spouse_name,in_law_family,gender,deceased,spouse_id,dob,dod FROM people ORDER BY position').fetchall()
            keys = ('id','name','parentId','birth','place','notes','nickname','degree','marriedName','spouseName','inLawFamily','gender','deceased','spouseId','dob','dod')
            people = [dict(zip(keys, row)) for row in rows]
            for person in people:
                if person['deceased'] is not None:
                    person['deceased'] = bool(person['deceased'])
            photos = [person['id'] for person in people if self.photo_path(person['id']).is_file()]
            return dict(revision=revision, people=people, photos=photos)

    def photo_path(self, person_id):
        filename = hashlib.sha256(person_id.encode('utf-8')).hexdigest() + '.image'
        return self.photos_dir / filename

    @staticmethod
    def image_type(data):
        if data.startswith(b'\xff\xd8\xff'):
            return 'image/jpeg'
        if data.startswith(b'\x89PNG\r\n\x1a\n'):
            return 'image/png'
        if len(data) >= 12 and data[:4] == b'RIFF' and data[8:12] == b'WEBP':
            return 'image/webp'
        return None

    def save_photo(self, person_id, content_type, data):
        if not data or len(data) > MAX_PHOTO:
            raise ValueError('Photo must be between 1 byte and 10 MB.')
        if self.image_type(data) != content_type:
            raise ValueError('Choose a valid JPEG, PNG, or WebP image.')
        with self.connect() as db:
            if not db.execute('SELECT 1 FROM people WHERE id=?', (person_id,)).fetchone():
                raise ValueError('Person does not exist.')
        self.photos_dir.mkdir(parents=True, exist_ok=True)
        target = self.photo_path(person_id)
        temporary = None
        try:
            with tempfile.NamedTemporaryFile(dir=self.photos_dir, prefix='.upload-', delete=False) as file:
                temporary = Path(file.name)
                file.write(data)
            temporary.replace(target)
        finally:
            if temporary and temporary.exists():
                temporary.unlink()

    def read_photo(self, person_id):
        with self.connect() as db:
            if not db.execute('SELECT 1 FROM people WHERE id=?', (person_id,)).fetchone():
                return None
        try:
            data = self.photo_path(person_id).read_bytes()
        except FileNotFoundError:
            return None
        content_type = self.image_type(data)
        if not content_type:
            raise ValueError('Stored photo is not a supported image.')
        return content_type, data

    def delete_photo(self, person_id):
        try:
            self.photo_path(person_id).unlink()
        except FileNotFoundError:
            pass

    def save(self, people, revision):
        clean = validate_people(people)
        with self.connect() as db:
            db.execute('BEGIN IMMEDIATE')
            current = db.execute("SELECT value FROM metadata WHERE key='revision'").fetchone()[0]
            if type(revision) is not int or revision != current:
                raise FileExistsError('Another window changed this tree. Reload before editing again.')
            retained = {person['id'] for person in clean}
            removed = [(key,) for (key,) in db.execute('SELECT id FROM people') if key not in retained]
            db.executemany('DELETE FROM people WHERE id=?', removed)
            self.insert(db, clean)
            db.execute("UPDATE metadata SET value=value+1 WHERE key='revision'")
            return current + 1


class Handler(SimpleHTTPRequestHandler):
    # Never serve database files or repository internals.
    allowed = {'/': 'index.html', '/index.html': 'index.html', '/styles.css': 'styles.css',
               '/app.js': 'app.js', '/assets/family-data.js': 'assets/family-data.js',
               '/assets/date-utils.js': 'assets/date-utils.js',
               '/Kulkarni-Family-Tree.drawio.html': 'Kulkarni-Family-Tree.drawio.html',
               '/Kulkarni-Family-Tree.drawio': 'Kulkarni-Family-Tree.drawio'}

    def local_request(self):
        return self.headers.get('Host') in {f'localhost:{self.server.server_port}', f'127.0.0.1:{self.server.server_port}'}

    def reply(self, code, body):
        data = json.dumps(body).encode()
        self.send_response(code)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Content-Length', str(len(data)))
        self.send_header('Cache-Control', 'no-store')
        self.send_header('X-Content-Type-Options', 'nosniff')
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        if not self.local_request():
            return self.reply(403, {'error': 'Use localhost to access this archive.'})
        path = urlsplit(self.path).path
        if path == '/api/people':
            return self.reply(200, self.server.archive.read())
        if path.startswith('/api/photos/'):
            raw_id = path[len('/api/photos/'):]
            if not raw_id or '/' in raw_id:
                return self.reply(404, {'error': 'Not found'})
            try:
                photo = self.server.archive.read_photo(unquote(raw_id))
                if photo is None:
                    return self.reply(404, {'error': 'Photo not found'})
                content_type, data = photo
                self.send_response(200)
                self.send_header('Content-Type', content_type)
                self.send_header('Content-Length', str(len(data)))
                self.send_header('Cache-Control', 'no-store')
                self.send_header('X-Content-Type-Options', 'nosniff')
                self.end_headers()
                self.wfile.write(data)
                return
            except (OSError, ValueError, sqlite3.Error):
                return self.reply(500, {'error': 'Photo could not be read'})
        if path not in self.allowed:
            return self.reply(404, {'error': 'Not found'})
        self.path = '/' + self.allowed[path]
        return super().do_GET()

    def do_HEAD(self):
        path = urlsplit(self.path).path
        if not self.local_request() or path not in self.allowed:
            self.send_error(404)
            return
        self.path = '/' + self.allowed[path]
        super().do_HEAD()

    def do_PUT(self):
        origin = self.headers.get('Origin')
        if not self.local_request() or (origin and origin != f'http://{self.headers.get("Host")}'):
            return self.reply(403, {'error': 'Local requests only'})
        path = urlsplit(self.path).path
        if path.startswith('/api/photos/'):
            raw_id = path[len('/api/photos/'):]
            if not raw_id or '/' in raw_id:
                return self.reply(404, {'error': 'Not found'})
            try:
                size = int(self.headers.get('Content-Length', '0'))
                if size <= 0 or size > MAX_PHOTO:
                    return self.reply(413, {'error': 'Photo must be 10 MB or smaller'})
                content_type = self.headers.get('Content-Type', '').split(';')[0]
                if content_type not in ('image/jpeg', 'image/png', 'image/webp'):
                    return self.reply(415, {'error': 'Expected a JPEG, PNG, or WebP image'})
                data = self.rfile.read(size)
                if len(data) != size:
                    return self.reply(400, {'error': 'Incomplete photo upload'})
                self.server.archive.save_photo(unquote(raw_id), content_type, data)
                return self.reply(200, {'saved': True})
            except ValueError as error:
                return self.reply(400, {'error': str(error)})
            except OSError:
                return self.reply(500, {'error': 'Photo could not be saved'})
            except sqlite3.Error:
                return self.reply(500, {'error': 'Database photo lookup failed'})
        if path != '/api/people':
            return self.reply(404, {'error': 'Not found'})
        try:
            size = int(self.headers.get('Content-Length', '0'))
            if size <= 0 or size > MAX_BODY:
                return self.reply(413, {'error': 'Invalid request size'})
            if self.headers.get('Content-Type', '').split(';')[0] != 'application/json':
                return self.reply(415, {'error': 'Expected JSON'})
            data = json.loads(self.rfile.read(size))
            if not isinstance(data, dict):
                raise ValueError('Expected an object.')
            revision = self.server.archive.save(data.get('people'), data.get('revision'))
            return self.reply(200, {'revision': revision})
        except FileExistsError as error:
            return self.reply(409, {'error': str(error)})
        except (ValueError, UnicodeError) as error:
            return self.reply(400, {'error': str(error)})
        except sqlite3.Error:
            return self.reply(500, {'error': 'Database save failed'})

    def do_DELETE(self):
        origin = self.headers.get('Origin')
        if not self.local_request() or (origin and origin != f'http://{self.headers.get("Host")}'):
            return self.reply(403, {'error': 'Local requests only'})
        path = urlsplit(self.path).path
        if not path.startswith('/api/photos/'):
            return self.reply(404, {'error': 'Not found'})
        raw_id = path[len('/api/photos/'):]
        if not raw_id or '/' in raw_id:
            return self.reply(404, {'error': 'Not found'})
        try:
            self.server.archive.delete_photo(unquote(raw_id))
            return self.reply(200, {'deleted': True})
        except OSError:
            return self.reply(500, {'error': 'Photo could not be deleted'})


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--port', type=int, default=8000)
    parser.add_argument('--db', type=Path, default=ROOT / 'data' / 'family.sqlite3')
    args = parser.parse_args()
    args.db.parent.mkdir(parents=True, exist_ok=True)
    bundled = ROOT / 'database' / 'family.sqlite3'
    if args.db == ROOT / 'data' / 'family.sqlite3' and not args.db.exists() and bundled.exists():
        shutil.copyfile(bundled, args.db)
    archive = Archive(args.db)
    server = ThreadingHTTPServer(('127.0.0.1', args.port), partial(Handler, directory=str(ROOT)))
    server.archive = archive
    print(f'Family archive: http://localhost:{server.server_port}', flush=True)
    print(f'SQLite database: {args.db}', flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print('\nArchive stopped.')
    finally:
        server.server_close()


if __name__ == '__main__':
    main()
