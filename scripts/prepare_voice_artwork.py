"""Add original voice banners from the indexed APK extracts (requires Pillow)."""
import csv
import io
import json
import re
from pathlib import Path
from zipfile import ZipFile

from PIL import Image

root = Path(__file__).resolve().parents[1]
catalog = root / 'docs/catalog'
editor = root / 'src/pages/editors'
artwork = editor / 'artwork'

def rows(name):
    with (catalog / name).open(encoding='utf-8-sig', newline='') as stream:
        return list(csv.DictReader(stream))

# Keep the illustrations already used for the default catalog.
defaults = {
    re.sub(r'[.\-+\s&]', '_', row['name_en'].strip().lower(), flags=re.ASCII)
    for row in rows('voices.csv')
}
source_by_hash = {}
aliases = {}
with ZipFile(catalog / 'piano-assets.zip') as archive:
    for row in sorted(rows('ui-media.csv'), key=lambda row: row['resource']):
        resource = row['resource']
        if not resource.startswith('mipmap/voice_') or (row['width'], row['height']) not in {('694', '279'), ('670', '255')}:
            continue
        stem = resource.removeprefix('mipmap/voice_')
        if stem in defaults:
            continue
        canonical = source_by_hash.setdefault(row['sha256'], stem)
        if canonical != stem:
            aliases[stem] = canonical
            continue
        target = artwork / f'{stem}.webp'
        if not target.exists():
            with Image.open(io.BytesIO(archive.read(f'ui/{resource}.png'))) as image:
                with target.open('xb') as stream:
                    image.save(stream, format='WEBP', quality=88, method=6)

manifest = editor / 'voiceArtworkAliases.json'
manifest.write_text(json.dumps(aliases, indent=2) + '\n', encoding='utf-8')
print(f'{len(source_by_hash)} original banners and {len(aliases)} aliases for voices outside the default catalog')
