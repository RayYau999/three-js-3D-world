"""Package the CSDI sheets around Tuen Mun Town Hall as an offline Cesium tileset.

Run with Python 3.10+; only the standard library is needed. HTTP ranges let us
read the original ZIPs (including ZIP64) without downloading unrelated LODs.
"""
import io
import json
import math
import os
import posixpath
import tempfile
import time
import urllib.parse
import urllib.request
import zipfile
import zlib
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path


OUT = Path(__file__).resolve().parents[1] / 'public' / 'tuen-mun'
LAT, LON = 22.3917, 113.9769
HALF = 500
MAX_LOD = 19
MODELS = 'landsd_rcd_1671677054006_62261'
ROADS = 'landsd_rcd_1637310758814_80061'
CREDIT = '© The Government of the Hong Kong SAR, Lands Department. Source: Common Spatial Data Infrastructure Portal.'


def get(url, headers=None, method='GET'):
    for attempt in range(3):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=headers or {}, method=method), timeout=60) as r:
                if headers and 'Range' in headers and r.status != 206:
                    raise ValueError(f'Server did not honour {headers["Range"]}')
                return r.headers, r.read()
        except OSError:
            if attempt == 2:
                raise
            time.sleep(2 ** attempt)


class RemoteZip(io.RawIOBase):
    def __init__(self, url):
        self.url = url
        self.length = int(get(url, method='HEAD')[0]['Content-Length'])
        self.pos = self.start = 0
        self.buffer = b''

    def seekable(self):
        return True

    def seek(self, offset, whence=os.SEEK_SET):
        self.pos = (0, self.pos, self.length)[whence] + offset
        return self.pos

    def tell(self):
        return self.pos

    def cache(self, start, size):
        end = min(start + size, self.length)
        if self.start <= start and end <= self.start + len(self.buffer):
            return
        _, self.buffer = get(self.url, {'Range': f'bytes={start}-{end - 1}'})
        self.start = start
        if len(self.buffer) != end - start:
            raise OSError('Incomplete ZIP range')

    def read(self, size=-1):
        size = min(size, self.length - self.pos) if size >= 0 else self.length - self.pos
        if size <= 0:
            return b''
        if not (self.start <= self.pos and self.pos + size <= self.start + len(self.buffer)):
            self.cache(self.pos, max(size, 4096))
        offset = self.pos - self.start
        self.pos += size
        return self.buffer[offset:offset + size]


def atomic_write(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    file = tempfile.NamedTemporaryFile(dir=path.parent, suffix='.part', delete=False)
    temp = Path(file.name)
    try:
        with file:
            file.write(data)
        # On Windows a dev server or indexer can briefly hold the old manifest
        # without delete-sharing. Keep the completed file and retry the rename.
        for attempt in range(7):
            try:
                temp.replace(path)
                break
            except PermissionError:
                if attempt == 6 or os.name != 'nt':
                    raise
                time.sleep(0.1 * 2 ** attempt)
    finally:
        temp.unlink(missing_ok=True)


def write_json(path, data):
    encoded = (json.dumps(data, ensure_ascii=False, separators=(',', ':'), allow_nan=False) + '\n').encode()
    if not path.exists() or path.read_bytes() != encoded:
        atomic_write(path, encoded)


def frame(lat, lon):
    """Column-major WGS84 east/north/up to Earth-centred, Earth-fixed."""
    phi, lam = map(math.radians, (lat, lon))
    s, c, sl, cl = math.sin(phi), math.cos(phi), math.sin(lam), math.cos(lam)
    e2 = 6.6943799901413165e-3
    n = 6378137 / math.sqrt(1 - e2 * s * s)
    return [-sl, cl, 0, 0, -s*cl, -s*sl, c, 0, c*cl, c*sl, s, 0, n*c*cl, n*c*sl, n*(1-e2)*s, 1]


ORIGIN = frame(LAT, LON)


def relative(matrix):
    # Inverse of the orthonormal town-centre frame times the sheet transform.
    result = []
    for col in range(4):
        v = [matrix[col*4 + i] - (ORIGIN[12+i] if col == 3 else 0) for i in range(3)]
        result.extend(sum(v[i] * ORIGIN[axis*4+i] for i in range(3)) for axis in range(3))
        result.append(int(col == 3))
    return result


def query(dataset, **params):
    url = f'https://portal.csdi.gov.hk/server/rest/services/common/{dataset}/FeatureServer/0/query?'
    # Enclose the ENU square; exact intersection is checked in local metres.
    dx, dy = (HALF + 2) / (111320 * math.cos(math.radians(LAT))), (HALF + 2) / 110700
    args = dict(f='json', where='1=1', geometryType='esriGeometryEnvelope', inSR=4326,
                geometry=f'{LON-dx},{LAT-dy},{LON+dx},{LAT+dy}', spatialRel='esriSpatialRelIntersects', **params)
    result = json.loads(get(url + urllib.parse.urlencode(args))[1])
    if 'features' not in result or result.get('exceededTransferLimit') or not result['features']:
        raise ValueError(f'Incomplete CSDI response for {dataset}: {str(result)[:200]}')
    return result['features']


def package_sheet(feature):
    name = feature['attributes']['SHEETNO']
    remote = RemoteZip(feature['attributes']['Format_3D_Tiles'])
    with zipfile.ZipFile(remote) as archive:
        def contents(path):
            info = archive.getinfo(path)
            remote.cache(info.header_offset, info.compress_size + 512)
            return archive.read(info)  # includes the publisher's CRC check

        root = json.loads(contents('tileset.json'))['root']
        matrix = relative(root['transform'])

        def intersects(volume):
            x, y, z, radius = volume['sphere']
            e, n = [matrix[i]*x + matrix[i+4]*y + matrix[i+8]*z + matrix[i+12] for i in range(2)]
            return math.hypot(max(0, abs(e)-HALF), max(0, abs(n)-HALF)) <= radius

        def subset(tile, folder):
            if not intersects(tile['boundingVolume']):
                return []
            member = posixpath.normpath(posixpath.join(folder, tile['content']['uri']))
            if member.startswith(('/', '../')):
                raise ValueError(f'Invalid archive member: {member}')
            filename = posixpath.basename(member)
            level = int(filename.split('_L')[1].split('_')[0]) if '_L' in filename else 13
            children = []
            if level < MAX_LOD:
                for child in tile.get('children', []):
                    children.extend(subset(child, folder))
            if level in (14, 15, 16) and children:
                return children  # skip intermediate downloads when the next LOD is available
            info = archive.getinfo(member)
            path = OUT / name / filename
            members[path] = info
            result = dict(boundingVolume=tile['boundingVolume'], content={'uri': f'{name}/{filename}'}, geometricError=0)
            if children:
                result.update(children=children, geometricError=tile['geometricError'])
            return [result]

        children = []
        members = {}
        for tile in root['children']:
            if intersects(tile['boundingVolume']):
                member = posixpath.normpath(tile['content']['uri'])
                subtree = json.loads(contents(member))['root']
                children.extend(subset(subtree, posixpath.dirname(member)))
        if not children:
            raise ValueError(f'No coverage from selected sheet {name}')
        pending = sorted(((info.header_offset, path, info) for path, info in members.items()
                          if not path.exists() or path.stat().st_size != info.file_size
                          or zlib.crc32(path.read_bytes()) != info.CRC), key=lambda item: item[0])
        # L19 comprises many small ZIP members. Combine nearby byte ranges,
        # while still letting ZipFile verify each individual member's CRC.
        i = 0
        while i < len(pending):
            start = pending[i][0]
            end = start + pending[i][2].compress_size + 512
            j = i + 1
            while j < len(pending):
                offset, _, info = pending[j]
                next_end = offset + info.compress_size + 512
                if offset > end + 128 * 1024 or next_end - start > 12 * 1024**2:
                    break
                end = next_end
                j += 1
            remote.cache(start, end - start)
            for _, path, info in pending[i:j]:
                data = archive.read(info)
                if data[:4] != b'b3dm':
                    raise ValueError(f'Invalid Cesium payload: {info.filename}')
                atomic_write(path, data)
            i = j
        print(f'{name}: packaged {len(children)} intersecting tile groups', flush=True)
        return dict(transform=matrix, boundingVolume=root['boundingVolume'], geometricError=300, children=children)


def main():
    sheets = query(MODELS, outFields='SHEETNO,Format_3D_Tiles', returnGeometry='false')
    print('Selected:', ', '.join(s['attributes']['SHEETNO'] for s in sheets), flush=True)
    with ThreadPoolExecutor(max_workers=6) as pool:
        children = list(pool.map(package_sheet, sheets))
    roads = []
    for f in query(ROADS, outFields='ENGLISHSTREETNAME', outSR=4326, maxAllowableOffset=0.000008, geometryPrecision=6):
        for path in f['geometry']['paths']:
            line = []
            for lon, lat in path:
                local = relative(frame(lat, lon))
                line.append([round(local[12], 1), round(-local[13], 1)])
            if len(line) > 1:
                roads.append({'name': f['attributes']['ENGLISHSTREETNAME'] or '', 'line': line})
    write_json(OUT / 'roads.json', roads)
    # The box also encloses the surrounding slivers of the source tiles.
    root = dict(transform=ORIGIN, boundingVolume={'box': [0,0,100, 800,0,0, 0,800,0, 0,0,300]},
                geometricError=400, refine='REPLACE', children=children)
    write_json(OUT / 'tileset.json', dict(asset={'version': '1.0', 'gltfUpAxis': 'Z'}, geometricError=400, root=root,
               extras={'copyright': CREDIT, 'dataset': MODELS, 'centre': [LON, LAT], 'width': 2*HALF,
                       'sheets': [s['attributes']['SHEETNO'] for s in sheets]}))


if __name__ == '__main__':
    main()
