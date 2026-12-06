"""Assemble the browser's real captured frames; run with the backend venv (Pillow)."""
import json
import tempfile
from pathlib import Path

from PIL import Image

root = Path(tempfile.gettempdir())
frames = json.loads((root / 'mobile-motion-frames.json').read_text())
images = [Image.open(frame['file']).convert('RGB') for frame in frames]
durations = [
    max(60, min(300, frames[index + 1]['time'] - frame['time']))
    if index + 1 < len(frames) else 800
    for index, frame in enumerate(frames)
]
output = root / 'mobile-motion-preview.gif'
images[0].save(output, save_all=True, append_images=images[1:], duration=durations, loop=0, optimize=True)
print(f'{output}: {len(images)} captured frames')
