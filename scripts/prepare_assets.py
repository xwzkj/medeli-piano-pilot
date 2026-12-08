"""Prepare offline catalogues and original audio from the documented APK extracts."""
import csv
import json
import zipfile
from pathlib import Path

root = Path(__file__).resolve().parents[1]
source = root / 'docs/catalog'
public = root / 'public'

def rows(name):
    with (source / (name + '.csv')).open(encoding='utf-8-sig', newline='') as stream:
        return list(csv.DictReader(stream))

catalog = {}
for category in ('voices', 'rhythms', 'songs'):
    groups = []
    entries = rows(category)
    for item in entries:
        item['id'] = int(item['id'])
        if item['group'] not in groups:
            groups.append(item['group'])
        item['groupIndex'] = groups.index(item['group'])
        if 'tempo_idx' in item:
            item['tempo_idx'] = int(item['tempo_idx'])
    catalog[category] = entries
midi_stats = {m['path']: m for m in rows('midi')}
for song in catalog['songs']:
    track = midi_stats[song['midi_by_tempo_idx']]
    song['localDuration'] = float(track['duration_s'])
    song['localBpm'] = round(float(track['initial_bpm']))
catalog['tempos'] = [dict(tempo_idx=int(x['tempo_idx']), ppqn=int(x['ppqn']), total_ticks=int(x['total_ticks']), initial_bpm=int(x['initial_bpm']), duration_s=float(x['duration_s']), events=[]) for x in rows('tempo-records')]
for x in rows('tempo-changes'):
    catalog['tempos'][int(x['tempo_idx']) - 1]['events'].append(dict(tick=int(x['tick']), bpm=int(x['bpm'])))
output = root / 'src/data'
output.mkdir(parents=True, exist_ok=True)
(output / 'catalog.json').write_text(json.dumps(catalog, ensure_ascii=False, separators=(',', ':')), encoding='utf8')
with zipfile.ZipFile(source / 'piano-assets.zip') as archive:
    for entry in archive.namelist():
        if entry.startswith('midi/') and entry.endswith('.mid'):
            target = public / 'midi' / Path(entry).name
        elif entry in ('ui/raw/click1.wav', 'ui/raw/click2.wav'):
            target = public / 'audio' / Path(entry).name
        else:
            continue
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(archive.read(entry))
