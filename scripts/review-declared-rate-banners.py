"""Render contact sheets from the official fund homepage images."""
import concurrent.futures
import io
import json
import subprocess
import sys

from PIL import Image, ImageDraw


def download(entry):
    code, url = entry
    try:
        data = subprocess.check_output(['curl', '-fsSL', '--max-time', '8', '--max-filesize',
                                        '4500000', url], stderr=subprocess.DEVNULL)
        image = Image.open(io.BytesIO(data))
        if image.width < 420 or image.height < 100:
            return None
        image.thumbnail((650, 300))
        return code, url, image.convert('RGB')
    except (OSError, subprocess.SubprocessError, ValueError):
        return None


with open(sys.argv[1]) as source:
    entries = dict((url, row['regNo'] or row['symbol']) for row in map(json.loads, source)
                   for site in row['sites'] for url in site['images'])
with concurrent.futures.ThreadPoolExecutor(max_workers=20) as pool:
    results = [result for result in pool.map(download, ((code, url) for url, code in entries.items()))
               if result]
for start in range(0, len(results), 12):
    sheet = Image.new('RGB', (1320, 1944), 'white')
    draw = ImageDraw.Draw(sheet)
    for i, (code, url, image) in enumerate(results[start:start + 12]):
        x, y = (i % 2) * 660, (i // 2) * 324
        sheet.paste(image, (x, y + 20))
        draw.text((x + 4, y + 3), f'{start + i}: {code} {url[:83]}', fill='black')
        print(start + i, code, url, sep='\t')
    sheet.save(f'{sys.argv[2]}-{start // 12}.jpg', quality=86)
