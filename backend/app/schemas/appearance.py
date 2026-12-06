"""Bounded, passive artwork and appearance settings for a saved explorer."""
import base64
import binascii
import struct
from typing import Annotated, Literal

from pydantic import Field, field_validator, model_validator

from app.schemas.common import RequestModel


class CartoonTraits(RequestModel):
    skinHex: str = Field(pattern=r'^#[0-9a-fA-F]{6}$')
    skinName: str = Field(max_length=60)
    hairHex: str = Field(pattern=r'^#[0-9a-fA-F]{6}$')
    hairColorLabel: str = Field(max_length=60)
    hairStyle: Literal['short', 'wavy', 'long']
    glassesStyle: Literal['none', 'round', 'square']
    beardStyle: Literal['none', 'goatee', 'full']
    headwearColorId: Literal['orange', 'indigo', 'emerald', 'rose', 'charcoal']

    @model_validator(mode='before')
    @classmethod
    def discard_photo_detection_hint(cls, value):
        # Older/open studio tabs include this detector hint. glassesStyle is
        # the editable choice; the hint is not part of a saved appearance.
        if isinstance(value, dict) and 'hasGlasses' in value:
            return {key: item for key, item in value.items() if key != 'hasGlasses'}
        return value


def png_size(value: str) -> tuple[int, int]:
    try:
        if not value.startswith('data:image/png;base64,'):
            raise ValueError()
        data = base64.b64decode(value.split(',', 1)[1], validate=True)
        if (len(data) > 2_097_152 or len(data) < 33
                or data[:16] != b'\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR'):
            raise ValueError()
        width, height = struct.unpack('>II', data[16:24])
        if not (1 <= width <= 1024 and 1 <= height <= 1024):
            raise ValueError()
    except (ValueError, binascii.Error, struct.error) as error:
        raise ValueError('Choose a PNG image up to 1024 pixels and 2 MB.') from error
    return width, height


PngImage = Annotated[str, Field(max_length=2_800_000)]


class SpriteCrop(RequestModel):
    x: int = Field(ge=0, le=1024)
    y: int = Field(ge=0, le=1024)
    w: int = Field(ge=1, le=1024)
    h: int = Field(ge=1, le=1024)


class SavedSprite(RequestModel):
    image: PngImage
    crop: SpriteCrop

    @model_validator(mode='after')
    def valid_image_and_crop(self):
        width, height = png_size(self.image)
        if self.crop.x >= width or self.crop.y >= height:
            raise ValueError('Sprite crop must start inside the image.')
        # Existing artwork includes a small crop margin at the image edge.
        if self.crop.w > width or self.crop.h > height:
            raise ValueError('Sprite crop cannot be larger than the image.')
        return self


class ExplorerAppearance(RequestModel):
    mode: Literal['runner', 'motorcycle']
    traits: CartoonTraits
    portrait_image: PngImage | None = None
    ai_sprite: SavedSprite | None = None
    use_ai: bool

    @field_validator('portrait_image')
    @classmethod
    def valid_portrait(cls, value):
        if value is not None:
            png_size(value)
        return value

    @model_validator(mode='after')
    def selection_has_artwork(self):
        if self.use_ai and self.ai_sprite is None:
            raise ValueError('Save the AI sprite before selecting it.')
        return self
