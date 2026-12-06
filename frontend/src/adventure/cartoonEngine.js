/** Canvas artwork and photo-to-vector pipeline ported from the supplied Cloudpath HTML. */

export const SCENIC_PRESETS = {
      alpine: {
        id: 'alpine',
        name: 'Alpine Dawn',
        isNight: false,
        skyBg: 'linear-gradient(180deg, #E8EEFF 0%, #F3F6FF 48%, #E4F5EE 100%)',
        farMountain: '#C7D2FE',
        midMountain: '#A5B4FC',
        nearHill: '#BBF7D0',
        foregroundMeadow: '#A7F3D0',
        treePrimary: '#10B981',
        treeSecondary: '#34D399',
        roadShoulder: '#FFFFFF',
        roadAsphaltTop: '#262F4A',
        roadAsphaltBottom: '#181E34',
        roadGlow: 'rgba(91, 92, 230, 0.25)'
      },
      sunset: {
        id: 'sunset',
        name: 'Golden Coast',
        isNight: false,
        skyBg: 'linear-gradient(180deg, #FDE68A 0%, #FDBA74 42%, #FECDD3 100%)',
        farMountain: '#F472B6',
        midMountain: '#FB7185',
        nearHill: '#FDBA74',
        foregroundMeadow: '#FCD34D',
        treePrimary: '#D97706',
        treeSecondary: '#F59E0B',
        roadShoulder: '#FFFBEB',
        roadAsphaltTop: '#312E59',
        roadAsphaltBottom: '#1E1B3A',
        roadGlow: 'rgba(245, 158, 11, 0.3)'
      },
      kyoto: {
        id: 'kyoto',
        name: 'Kyoto Pass',
        isNight: false,
        skyBg: 'linear-gradient(180deg, #FCE7F3 0%, #FDF2F8 52%, #ECFDF5 100%)',
        farMountain: '#FBCFE8',
        midMountain: '#F9A8D4',
        nearHill: '#A7F3D0',
        foregroundMeadow: '#6EE7B7',
        treePrimary: '#EC4899',
        treeSecondary: '#F472B6',
        roadShoulder: '#FFFFFF',
        roadAsphaltTop: '#292524',
        roadAsphaltBottom: '#1C1917',
        roadGlow: 'rgba(236, 72, 153, 0.24)'
      },
      midnight: {
        id: 'midnight',
        name: 'Midnight Neon',
        isNight: true,
        skyBg: 'linear-gradient(180deg, #0F172A 0%, #1E1B4B 56%, #312E81 100%)',
        farMountain: '#312E81',
        midMountain: '#3730A3',
        nearHill: '#1E293B',
        foregroundMeadow: '#0F172A',
        treePrimary: '#6366F1',
        treeSecondary: '#818CF8',
        roadShoulder: '#818CF8',
        roadAsphaltTop: '#0F172A',
        roadAsphaltBottom: '#020617',
        roadGlow: 'rgba(99, 102, 241, 0.45)'
      }
    };

export const SKIN_PALETTE = [
      { id: 'porcelain', name: 'Fair Warm', hex: '#FCE0C9' },
      { id: 'ivory', name: 'Light Peach', hex: '#F6C9A6' },
      { id: 'sand', name: 'Warm Sand', hex: '#E8B084' },
      { id: 'honey', name: 'Golden Tan', hex: '#D19162' },
      { id: 'chestnut', name: 'Rich Bronze', hex: '#A96B43' },
      { id: 'espresso', name: 'Deep Umber', hex: '#6F4229' }
    ];

export const HEADWEAR_PALETTE = [
      { id: 'orange', name: 'Burnt Orange', main: '#F97316', dark: '#C2410C', accent: '#FDBA74' },
      { id: 'indigo', name: 'Cloud Indigo', main: '#5B5CE6', dark: '#3730A3', accent: '#A5B4FC' },
      { id: 'emerald', name: 'Forest Emerald', main: '#10B981', dark: '#047857', accent: '#6EE7B7' },
      { id: 'rose', name: 'Coral Rose', main: '#F43F5E', dark: '#BE123C', accent: '#FDA4AF' },
      { id: 'charcoal', name: 'Slate Graphite', main: '#334155', dark: '#0F172A', accent: '#94A3B8' }
    ];

export function hexToRgb(hex) {
      const clean = hex.replace('#', '');
      const num = parseInt(clean, 16);
      return { r: (num >> 16) & 255, g: (num >> 8) & 255, b: num & 255 };
    }

export function quantizeSkinTone(r, g, b) {
      let best = SKIN_PALETTE[2];
      let bestDist = Infinity;
      for (const swatch of SKIN_PALETTE) {
        const rgb = hexToRgb(swatch.hex);
        const d = (r - rgb.r) ** 2 + (g - rgb.g) ** 2 + (b - rgb.b) ** 2;
        if (d < bestDist) {
          bestDist = d;
          best = swatch;
        }
      }
      return best;
    }

export function analyzeSelfieAttributes(sourceImg) {
      const w = 96;
      const h = 96;
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      const ctx = c.getContext('2d');
      ctx.drawImage(sourceImg, 0, 0, w, h);
      const data = ctx.getImageData(0, 0, w, h).data;

      const getPixel = (x, y) => {
        const i = (Math.min(h - 1, Math.max(0, y)) * w + Math.min(w - 1, Math.max(0, x))) * 4;
        const r = data[i], g = data[i + 1], b = data[i + 2];
        const lum = 0.299 * r + 0.587 * g + 0.114 * b;
        return { r, g, b, lum };
      };

      let sr = 0, sg = 0, sb = 0, sCount = 0, cheekLumSum = 0;
      for (let y = 46; y <= 60; y++) {
        for (const xRange of [[26, 36], [60, 70]]) {
          for (let x = xRange[0]; x <= xRange[1]; x++) {
            const p = getPixel(x, y);
            if (p.lum > 40 && p.lum < 242) {
              sr += p.r;
              sg += p.g;
              sb += p.b;
              cheekLumSum += p.lum;
              sCount++;
            }
          }
        }
      }
      const avgSkinR = sCount ? sr / sCount : 232;
      const avgSkinG = sCount ? sg / sCount : 176;
      const avgSkinB = sCount ? sb / sCount : 132;
      const cheekLum = sCount ? cheekLumSum / sCount : 175;
      const matchedSkin = quantizeSkinTone(avgSkinR, avgSkinG, avgSkinB);

      let hr = 0, hg = 0, hb = 0, hCount = 0;
      let sideHairDarkCount = 0, sideSampleCount = 0;
      for (let y = 10; y <= 24; y++) {
        for (let x = 28; x <= 68; x++) {
          const p = getPixel(x, y);
          if (p.lum < 215) {
            hr += p.r;
            hg += p.g;
            hb += p.b;
            hCount++;
          }
        }
      }
      for (let y = 52; y <= 76; y++) {
        for (const x of [16, 18, 78, 80]) {
          const p = getPixel(x, y);
          sideSampleCount++;
          if (Math.abs(p.lum - cheekLum) > 35 && p.lum < 165) sideHairDarkCount++;
        }
      }
      const hairHex = hCount
        ? '#' +
          [Math.round(hr / hCount), Math.round(hg / hCount), Math.round(hb / hCount)]
            .map((v) => Math.min(255, Math.max(0, v)).toString(16).padStart(2, '0'))
            .join('')
        : '#261A14';
      const hairLum = hCount ? 0.299 * (hr / hCount) + 0.587 * (hg / hCount) + 0.114 * (hb / hCount) : 42;
      const hairColorLabel =
        hairLum < 55 ? 'Dark Hair' : hairLum < 105 ? 'Chestnut Hair' : hairLum < 160 ? 'Warm Auburn' : 'Light Blonde';
      const hairStyle =
        sideHairDarkCount / Math.max(1, sideSampleCount) > 0.52 ? 'long' : hCount > 380 ? 'wavy' : 'short';

      let eyeBandGradient = 0;
      let bridgeContrast = 0;
      let eyeSamples = 0;
      for (let y = 36; y <= 46; y++) {
        for (let x = 26; x <= 70; x++) {
          const pCenter = getPixel(x, y);
          const pAbove = getPixel(x, y - 2);
          const pBelow = getPixel(x, y + 2);
          const vGrad = Math.abs(pAbove.lum - pBelow.lum);
          if (vGrad > 28) eyeBandGradient += vGrad;
          eyeSamples++;
        }
        const bridgeP = getPixel(48, y);
        if (cheekLum - bridgeP.lum > 34) bridgeContrast += (cheekLum - bridgeP.lum);
      }
      const normEyeGrad = eyeBandGradient / Math.max(1, eyeSamples);
      const hasGlasses = normEyeGrad > 11.5 || bridgeContrast > 95;
      const glassesStyle = hasGlasses ? (bridgeContrast > 140 ? 'round' : 'square') : 'none';

      let jawLumSum = 0;
      let jawVariance = 0;
      let jawCount = 0;
      for (let y = 68; y <= 84; y++) {
        for (let x = 32; x <= 64; x++) {
          const p = getPixel(x, y);
          const pNext = getPixel(x + 1, y);
          jawLumSum += p.lum;
          jawVariance += Math.abs(p.lum - pNext.lum);
          jawCount++;
        }
      }
      const avgJawLum = jawCount ? jawLumSum / jawCount : cheekLum;
      const avgJawTex = jawCount ? jawVariance / jawCount : 0;
      const lumDrop = cheekLum - avgJawLum;

      let beardStyle = 'none';
      if (lumDrop > 24 && avgJawTex > 6.5) {
        beardStyle = 'full';
      } else if (lumDrop > 13 || avgJawTex > 9.5) {
        beardStyle = 'goatee';
      }

      return {
        skinHex: matchedSkin.hex,
        skinName: matchedSkin.name,
        hairHex,
        hairColorLabel,
        hairStyle,
        hasGlasses,
        glassesStyle,
        beardStyle
      };
    }

export function extractAmbientAccent(sourceImg) {
      const c = document.createElement('canvas');
      c.width = 32;
      c.height = 32;
      const ctx = c.getContext('2d');
      ctx.drawImage(sourceImg, 0, 0, 32, 32);
      const data = ctx.getImageData(0, 0, 32, 32).data;
      let r = 0, g = 0, b = 0, count = 0;
      for (let i = 0; i < data.length; i += 4) {
        const lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
        if (lum > 35 && lum < 235) {
          r += data[i];
          g += data[i + 1];
          b += data[i + 2];
          count++;
        }
      }
      if (!count) return { glow: 'rgba(91, 92, 230, 0.32)', hex: '#5B5CE6' };
      r = Math.round(r / count);
      g = Math.round(g / count);
      b = Math.round(b / count);
      const hex = '#' + [r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('');
      return { glow: `rgba(${r}, ${g}, ${b}, 0.42)`, hex };
    }

export function shadeHex(hex, percent) {
      const num = parseInt(hex.replace('#', ''), 16);
      const amt = Math.round(2.55 * percent);
      const R = Math.min(255, Math.max(0, (num >> 16) + amt));
      const G = Math.min(255, Math.max(0, ((num >> 8) & 0x00ff) + amt));
      const B = Math.min(255, Math.max(0, (num & 0x0000ff) + amt));
      return '#' + (0x1000000 + R * 0x10000 + G * 0x100 + B).toString(16).slice(1);
    }

export function roundRectPath(ctx, x, y, w, h, r) {
      const radius = Math.min(r, w / 2, h / 2);
      ctx.beginPath();
      ctx.moveTo(x + radius, y);
      ctx.arcTo(x + w, y, x + w, y + h, radius);
      ctx.arcTo(x + w, y + h, x, y + h, radius);
      ctx.arcTo(x, y + h, x, y, radius);
      ctx.arcTo(x, y, x + w, y, radius);
      ctx.closePath();
    }

export function createCartoonizedPortraitCanvas(sourceImg) {
      const size = 160;
      const c = document.createElement('canvas');
      c.width = size;
      c.height = size;
      const ctx = c.getContext('2d');

      const iw = sourceImg.naturalWidth || sourceImg.width || size;
      const ih = sourceImg.naturalHeight || sourceImg.height || size;
      const minSide = Math.min(iw, ih);
      const sx = (iw - minSide) / 2;
      const sy = Math.max(0, (ih - minSide) * 0.25);

      ctx.save();
      ctx.filter = 'contrast(1.16) saturate(1.28) brightness(1.04)';
      ctx.drawImage(sourceImg, sx, sy, minSide, minSide, 0, 0, size, size);
      ctx.restore();

      const imgData = ctx.getImageData(0, 0, size, size);
      const d = imgData.data;
      const levels = 10;
      const step = 255 / levels;
      for (let i = 0; i < d.length; i += 4) {
        d[i] = Math.min(255, Math.round(d[i] / step) * step);
        d[i + 1] = Math.min(255, Math.round(d[i + 1] / step) * step);
        d[i + 2] = Math.min(255, Math.round(d[i + 2] / step) * step);
      }
      ctx.putImageData(imgData, 0, 0);
      return c;
    }

export function drawMedallionPortraitHead(ctx, { portraitCanvas, mode, traits }) {
      const hw = HEADWEAR_PALETTE.find((h) => h.id === (traits?.headwearColorId || 'orange')) || HEADWEAR_PALETTE[0];
      const ink = '#1E1B38';

      ctx.save();
      ctx.fillStyle = '#FFFFFF';
      ctx.strokeStyle = ink;
      ctx.lineWidth = 2.8;
      ctx.beginPath();
      ctx.arc(0, -16, 21.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.save();
      ctx.beginPath();
      ctx.arc(0, -16, 19.2, 0, Math.PI * 2);
      ctx.clip();
      ctx.drawImage(portraitCanvas, -19.5, -35.5, 39, 39);

      if (mode === 'motorcycle') {
        ctx.fillStyle = 'rgba(56, 189, 248, 0.30)';
        ctx.fillRect(-20, -24, 40, 8);
      }
      ctx.restore();

      ctx.fillStyle = mode === 'motorcycle' ? '#5B5CE6' : hw.main;
      ctx.strokeStyle = ink;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.arc(0, -40.5, 4.3, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.restore();
    }

export function removeBackgroundToTransparentSprite(sourceImg) {
      const w = sourceImg.naturalWidth || sourceImg.width || 512;
      const h = sourceImg.naturalHeight || sourceImg.height || 512;
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      const ctx = c.getContext('2d');
      ctx.drawImage(sourceImg, 0, 0, w, h);

      const imgData = ctx.getImageData(0, 0, w, h);
      const d = imgData.data;

      const samples = [
        [2, 2], [w - 3, 2], [2, h - 3], [w - 3, h - 3],
        [Math.floor(w * 0.1), 4], [Math.floor(w * 0.9), 4]
      ];
      let br = 0, bg = 0, bb = 0;
      for (const [sx, sy] of samples) {
        const idx = (sy * w + sx) * 4;
        br += d[idx];
        bg += d[idx + 1];
        bb += d[idx + 2];
      }
      br /= samples.length;
      bg /= samples.length;
      bb /= samples.length;

      const visited = new Uint8Array(w * h);
      const stack = [];
      const pushIfBg = (x, y) => {
        if (x < 0 || x >= w || y < 0 || y >= h) return;
        const p = y * w + x;
        if (visited[p]) return;
        const i = p * 4;
        const dist = Math.hypot(d[i] - br, d[i + 1] - bg, d[i + 2] - bb);
        if (dist < 48) {
          visited[p] = 1;
          stack.push(p);
        }
      };

      for (let x = 0; x < w; x++) {
        pushIfBg(x, 0);
        pushIfBg(x, h - 1);
      }
      for (let y = 0; y < h; y++) {
        pushIfBg(0, y);
        pushIfBg(w - 1, y);
      }

      while (stack.length > 0) {
        const p = stack.pop();
        const x = p % w;
        const y = (p - x) / w;
        d[p * 4 + 3] = 0;
        pushIfBg(x + 1, y);
        pushIfBg(x - 1, y);
        pushIfBg(x, y + 1);
        pushIfBg(x, y - 1);
      }

      ctx.putImageData(imgData, 0, 0);

      let minX = w, minY = h, maxX = 0, maxY = 0;
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          if (d[(y * w + x) * 4 + 3] > 30) {
            if (x < minX) minX = x;
            if (x > maxX) maxX = x;
            if (y < minY) minY = y;
            if (y > maxY) maxY = y;
          }
        }
      }
      if (maxX <= minX || maxY <= minY) {
        minX = 0; minY = 0; maxX = w; maxY = h;
      }

      return {
        canvas: c,
        crop: {
          x: Math.max(0, minX - 4),
          y: Math.max(0, minY - 4),
          w: Math.min(w, maxX - minX + 8),
          h: Math.min(h, maxY - minY + 8)
        }
      };
    }

export function drawFullBodyAiCharacter25D(ctx, {
      aiSpriteObj,
      mode,
      time,
      isMoving,
      celebrateProgress
    }) {
      const { canvas: spriteCanvas, crop } = aiSpriteObj;
      const targetH = mode === 'motorcycle' ? 74 : 78;
      const aspect = crop.w / Math.max(1, crop.h);
      const targetW = targetH * aspect;

      const stridePhase = isMoving ? time * 14 : time * 2.6;
      const hopY = isMoving
        ? Math.abs(Math.sin(stridePhase)) * 6.5
        : celebrateProgress > 0
        ? Math.sin(celebrateProgress * Math.PI) * 18
        : Math.sin(time * 2.6) * 1.4;

      const stretchY = isMoving
        ? 1 + Math.cos(stridePhase * 2) * 0.045
        : celebrateProgress > 0
        ? 1 + Math.sin(celebrateProgress * Math.PI) * 0.08
        : 1 + Math.sin(time * 2.6) * 0.015;
      const stretchX = 1 / Math.sqrt(stretchY);
      const tilt = isMoving
        ? (mode === 'motorcycle' ? 0.08 : 0.11 + Math.sin(stridePhase) * 0.04)
        : Math.sin(time * 1.8) * 0.02;

      ctx.save();
      ctx.translate(0, -hopY);
      ctx.rotate(tilt);
      ctx.scale(stretchX, stretchY);

      ctx.shadowColor = 'rgba(20, 24, 41, 0.22)';
      ctx.shadowBlur = 7;
      ctx.shadowOffsetY = 3;

      ctx.drawImage(
        spriteCanvas,
        crop.x,
        crop.y,
        crop.w,
        crop.h,
        -targetW / 2,
        -targetH,
        targetW,
        targetH
      );
      ctx.restore();
    }

export function drawVectorCartoonHead(ctx, {
      mode,
      traits,
      time = 0,
      showHeadwear = true,
      nonAiPortraitCanvas = null
    }) {
      if (nonAiPortraitCanvas) {
        drawMedallionPortraitHead(ctx, {
          portraitCanvas: nonAiPortraitCanvas,
          mode,
          traits
        });
        return;
      }

      const {
        skinHex = '#E8B084',
        hairHex = '#261A14',
        hairStyle = 'short',
        glassesStyle = 'none',
        beardStyle = 'none',
        headwearColorId = 'orange'
      } = traits || {};

      const hw = HEADWEAR_PALETTE.find((h) => h.id === headwearColorId) || HEADWEAR_PALETTE[0];
      const darkHair = shadeHex(hairHex, -22);
      const cheekShade = shadeHex(skinHex, -12);
      const noseShade = shadeHex(skinHex, -18);
      const ink = '#1E1B38';
      const blink = Math.sin(time * 2.35) > 0.968 ? 0.14 : 1;

      ctx.save();
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';

      ctx.fillStyle = hairHex;
      ctx.strokeStyle = ink;
      ctx.lineWidth = 2.4;
      if (hairStyle === 'long') {
        roundRectPath(ctx, -22, -32, 44, 44, 18);
        ctx.fill();
        ctx.stroke();
      } else {
        ctx.beginPath();
        ctx.ellipse(0, -18, 21.5, 20.5, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }

      ctx.beginPath();
      ctx.arc(-18, -11, hairStyle === 'wavy' ? 8 : 6.5, 0, Math.PI * 2);
      ctx.arc(18, -11, hairStyle === 'wavy' ? 8 : 6.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      [-18.5, 18.5].forEach((earX, idx) => {
        ctx.fillStyle = skinHex;
        ctx.strokeStyle = ink;
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.ellipse(earX, -13, 3.8, 5.2, idx === 0 ? -0.15 : 0.15, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        ctx.strokeStyle = cheekShade;
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.arc(earX + (idx === 0 ? 0.8 : -0.8), -13, 2.0, 0.3 * Math.PI, 1.5 * Math.PI);
        ctx.stroke();
      });

      const faceGrad = ctx.createRadialGradient(-4, -18, 3, 0, -14, 21);
      faceGrad.addColorStop(0, shadeHex(skinHex, 8));
      faceGrad.addColorStop(0.75, skinHex);
      faceGrad.addColorStop(1, cheekShade);

      ctx.fillStyle = faceGrad;
      ctx.strokeStyle = ink;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.ellipse(0, -14, 17.5, 19.5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = 'rgba(244, 114, 128, 0.28)';
      ctx.beginPath();
      ctx.ellipse(-9.8, -10.2, 3.8, 2.2, 0, 0, Math.PI * 2);
      ctx.ellipse(9.8, -10.2, 3.8, 2.2, 0, 0, Math.PI * 2);
      ctx.fill();

      if (beardStyle === 'full') {
        ctx.fillStyle = hairHex;
        ctx.strokeStyle = ink;
        ctx.lineWidth = 2.1;
        ctx.beginPath();
        ctx.moveTo(-16.5, -13);
        ctx.quadraticCurveTo(-17.8, 3.5, 0, 5.8);
        ctx.quadraticCurveTo(17.8, 3.5, 16.5, -13);
        ctx.lineTo(13.2, -13);
        ctx.quadraticCurveTo(11.5, -5.5, 0, -5.5);
        ctx.quadraticCurveTo(-11.5, -5.5, -13.2, -13);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = darkHair;
        ctx.beginPath();
        ctx.moveTo(-8.5, -6.8);
        ctx.quadraticCurveTo(0, -10.2, 8.5, -6.8);
        ctx.quadraticCurveTo(4, -4.8, 0, -6.2);
        ctx.quadraticCurveTo(-4, -4.8, -8.5, -6.8);
        ctx.closePath();
        ctx.fill();
      } else if (beardStyle === 'goatee') {
        ctx.fillStyle = hairHex;
        ctx.strokeStyle = ink;
        ctx.lineWidth = 1.9;
        ctx.beginPath();
        ctx.moveTo(-7.5, -6.5);
        ctx.quadraticCurveTo(0, -9.8, 7.5, -6.5);
        ctx.quadraticCurveTo(8.5, 3.2, 0, 5.0);
        ctx.quadraticCurveTo(-8.5, 3.2, -7.5, -6.5);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }

      [-6.4, 6.4].forEach((ex) => {
        ctx.save();
        ctx.translate(ex, -14.5);
        ctx.scale(1, blink);

        ctx.fillStyle = '#FFFFFF';
        ctx.beginPath();
        ctx.ellipse(0, 0, 3.3, 3.9, 0, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = '#1E1B38';
        ctx.beginPath();
        ctx.ellipse(0.2, 0.2, 2.35, 3.0, 0, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = '#FFFFFF';
        ctx.beginPath();
        ctx.arc(-0.7, -1.0, 1.05, 0, Math.PI * 2);
        ctx.arc(0.9, 0.8, 0.48, 0, Math.PI * 2);
        ctx.fill();

        ctx.restore();
      });

      ctx.strokeStyle = darkHair;
      ctx.lineWidth = 2.1;
      ctx.beginPath();
      ctx.moveTo(-9.6, -19.8);
      ctx.quadraticCurveTo(-6.4, -21.8, -3.4, -19.8);
      ctx.moveTo(3.4, -19.8);
      ctx.quadraticCurveTo(6.4, -21.8, 9.6, -19.8);
      ctx.stroke();

      ctx.strokeStyle = noseShade;
      ctx.lineWidth = 1.9;
      ctx.beginPath();
      ctx.moveTo(-0.5, -13.5);
      ctx.quadraticCurveTo(1.8, -11.2, -0.6, -10.5);
      ctx.stroke();

      ctx.fillStyle = '#FFFFFF';
      ctx.strokeStyle = beardStyle !== 'none' ? '#FFF1F2' : '#9F1239';
      ctx.lineWidth = 2.0;
      ctx.beginPath();
      ctx.arc(0, -8.2, 4.3, 0.12 * Math.PI, 0.88 * Math.PI);
      if (beardStyle !== 'none') {
        ctx.closePath();
        ctx.fill();
      }
      ctx.stroke();

      if (glassesStyle === 'round' || glassesStyle === 'square') {
        ctx.save();
        ctx.strokeStyle = '#1E1B38';
        ctx.fillStyle = 'rgba(224, 242, 254, 0.26)';
        ctx.lineWidth = 2.0;

        if (glassesStyle === 'round') {
          [-6.6, 6.6].forEach((gx) => {
            ctx.beginPath();
            ctx.arc(gx, -14.5, 5.1, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
          });
        } else {
          [-11.8, 1.4].forEach((gx) => {
            roundRectPath(ctx, gx, -19.2, 10.4, 8.8, 2.6);
            ctx.fill();
            ctx.stroke();
          });
        }

        ctx.beginPath();
        ctx.moveTo(-1.5, -15.0);
        ctx.quadraticCurveTo(0, -16.2, 1.5, -15.0);
        ctx.moveTo(-11.8, -15.2);
        ctx.lineTo(-16.8, -14.2);
        ctx.moveTo(11.8, -15.2);
        ctx.lineTo(16.8, -14.2);
        ctx.stroke();

        ctx.strokeStyle = 'rgba(255, 255, 255, 0.75)';
        ctx.lineWidth = 1.3;
        ctx.beginPath();
        ctx.moveTo(-8.4, -16.8);
        ctx.lineTo(-5.4, -12.6);
        ctx.moveTo(4.8, -16.8);
        ctx.lineTo(7.8, -12.6);
        ctx.stroke();
        ctx.restore();
      }

      if (!showHeadwear) {
        ctx.fillStyle = hairHex;
        ctx.strokeStyle = ink;
        ctx.lineWidth = 2.3;
        ctx.beginPath();
        ctx.moveTo(-17.5, -17);
        ctx.quadraticCurveTo(-18, -36, 0, -36);
        ctx.quadraticCurveTo(18, -36, 17.5, -17);
        ctx.quadraticCurveTo(10, -24, 3, -20.5);
        ctx.quadraticCurveTo(-3, -25, -10, -20.5);
        ctx.quadraticCurveTo(-14, -22, -17.5, -17);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      } else if (mode === 'motorcycle') {
        const helmetGrad = ctx.createLinearGradient(-20, -38, 20, -16);
        helmetGrad.addColorStop(0, '#6366F1');
        helmetGrad.addColorStop(0.55, '#4F46E5');
        helmetGrad.addColorStop(1, '#312E81');

        ctx.fillStyle = helmetGrad;
        ctx.strokeStyle = ink;
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.arc(0, -16.5, 21.5, Math.PI * 0.94, Math.PI * 2.06);
        ctx.quadraticCurveTo(21, -8, 16, -6);
        ctx.lineTo(14.5, -18);
        ctx.quadraticCurveTo(0, -24.5, -14.5, -18);
        ctx.lineTo(-16, -6);
        ctx.quadraticCurveTo(-21, -8, -21.5, -16.5);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = '#38BDF8';
        roundRectPath(ctx, -3, -37.5, 6, 13, 3);
        ctx.fill();

        ctx.fillStyle = hairHex;
        ctx.beginPath();
        ctx.moveTo(-12, -21);
        ctx.quadraticCurveTo(-6, -17.5, -1, -21);
        ctx.quadraticCurveTo(5, -17, 11, -21);
        ctx.quadraticCurveTo(0, -24.5, -12, -21);
        ctx.fill();

        ctx.fillStyle = 'rgba(56, 189, 248, 0.34)';
        ctx.strokeStyle = '#E0F2FE';
        ctx.lineWidth = 1.6;
        roundRectPath(ctx, -16.5, -25.2, 33, 7.5, 3.8);
        ctx.fill();
        ctx.stroke();
      } else {
        ctx.fillStyle = hairHex;
        ctx.beginPath();
        ctx.moveTo(-14, -22);
        ctx.quadraticCurveTo(-8, -17.5, -2, -21.5);
        ctx.quadraticCurveTo(4, -17, 10, -21);
        ctx.quadraticCurveTo(14, -18, 15.5, -22);
        ctx.quadraticCurveTo(0, -26, -14, -22);
        ctx.fill();

        const beanieGrad = ctx.createLinearGradient(0, -40, 0, -20);
        beanieGrad.addColorStop(0, hw.main);
        beanieGrad.addColorStop(1, hw.dark);
        ctx.fillStyle = beanieGrad;
        ctx.strokeStyle = ink;
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.arc(0, -21, 19.5, Math.PI, Math.PI * 2);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = hw.accent;
        ctx.beginPath();
        ctx.arc(0, -41.5, 4.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = hw.dark;
        roundRectPath(ctx, -20.2, -26.5, 40.4, 8.2, 4.1);
        ctx.fill();
        ctx.stroke();

        ctx.strokeStyle = 'rgba(255, 255, 255, 0.42)';
        ctx.lineWidth = 1.4;
        for (let rx = -14; rx <= 14; rx += 5.5) {
          ctx.beginPath();
          ctx.moveTo(rx, -25.5);
          ctx.lineTo(rx, -19.2);
          ctx.stroke();
        }
      }

      ctx.restore();
    }

export function generateVectorAvatarBadgeUrl(traits) {
      const c = document.createElement('canvas');
      c.width = 128;
      c.height = 128;
      const ctx = c.getContext('2d');

      const bgGrad = ctx.createLinearGradient(0, 0, 128, 128);
      bgGrad.addColorStop(0, '#EEF2FF');
      bgGrad.addColorStop(1, '#DDD6FE');
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, 128, 128);

      ctx.fillStyle = '#EA580C';
      ctx.strokeStyle = '#1E1B38';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.ellipse(64, 126, 42, 28, 0, Math.PI, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = traits.skinHex || '#E8B084';
      roundRectPath(ctx, 54, 86, 20, 18, 6);
      ctx.fill();
      ctx.stroke();

      ctx.save();
      ctx.translate(64, 92);
      ctx.scale(2.05, 2.05);
      drawVectorCartoonHead(ctx, {
        mode: 'runner',
        traits,
        time: 0.4,
        showHeadwear: false
      });
      ctx.restore();

      return c.toDataURL('image/png');
    }

export function drawStudentRunner25D(ctx, {
      time,
      isMoving,
      celebrateProgress,
      traits,
      nonAiPortraitCanvas = null,
      aiImage = null,
      useAiHead = false
    }) {
      if (useAiHead && aiImage?.canvas) {
        drawFullBodyAiCharacter25D(ctx, {
          aiSpriteObj: aiImage,
          mode: 'runner',
          time,
          isMoving,
          celebrateProgress
        });
        return;
      }

      const skinHex = traits?.skinHex || '#E8B084';
      const hw = HEADWEAR_PALETTE.find((h) => h.id === (traits?.headwearColorId || 'orange')) || HEADWEAR_PALETTE[0];
      const ink = '#1E1B38';
      const darkSkin = shadeHex(skinHex, -16);
      const stride = isMoving ? Math.sin(time * 13.5) : 0;
      const bounce = isMoving
        ? Math.abs(Math.cos(time * 13.5)) * 4.5
        : celebrateProgress > 0
        ? Math.sin(celebrateProgress * Math.PI) * 18
        : Math.sin(time * 2.6) * 1.4;

      ctx.save();
      ctx.translate(0, -bounce);
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';

      const bodyLean = isMoving ? 0.14 : Math.sin(time * 1.8) * 0.02;
      ctx.rotate(bodyLean);

      ctx.save();
      ctx.translate(-3, -39);
      ctx.rotate(isMoving ? -stride * 0.65 : Math.sin(time * 2.2) * 0.06);
      ctx.fillStyle = '#B45309';
      ctx.strokeStyle = ink;
      ctx.lineWidth = 2.2;
      roundRectPath(ctx, -3.5, 0, 7, 15, 3.5);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = darkSkin;
      ctx.beginPath();
      ctx.arc(0, 16.5, 3.6, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();

      ctx.save();
      ctx.translate(-3, -21);
      ctx.rotate(isMoving ? stride * 0.72 : 0);
      ctx.fillStyle = '#0F172A';
      ctx.strokeStyle = ink;
      ctx.lineWidth = 2.3;
      roundRectPath(ctx, -4.5, 0, 9, 17, 4);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = hw.dark;
      roundRectPath(ctx, -4.5, 14, 14, 6.5, 3);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#FFFFFF';
      roundRectPath(ctx, -4.5, 18.5, 14.5, 2.5, 1.2);
      ctx.fill();
      ctx.restore();

      ctx.fillStyle = '#2563EB';
      ctx.strokeStyle = ink;
      ctx.lineWidth = 2.3;
      roundRectPath(ctx, -16.5, -42, 10, 20, 4.5);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#60A5FA';
      roundRectPath(ctx, -18, -34, 5, 10, 2.5);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#F8FAFC';
      ctx.strokeStyle = ink;
      ctx.lineWidth = 2.4;
      roundRectPath(ctx, -10.5, -43, 21, 24, 6);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = hw.main;
      roundRectPath(ctx, -10.8, -43, 12, 24, 5);
      ctx.fill();
      ctx.stroke();

      ctx.strokeStyle = '#1E3A8A';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(-6, -42);
      ctx.lineTo(-6, -20);
      ctx.moveTo(-10, -32);
      ctx.lineTo(1, -32);
      ctx.stroke();

      ctx.save();
      ctx.translate(3, -21);
      ctx.rotate(isMoving ? -stride * 0.72 : 0);
      ctx.fillStyle = '#1E293B';
      ctx.strokeStyle = ink;
      ctx.lineWidth = 2.3;
      roundRectPath(ctx, -4.5, 0, 9, 17, 4);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = hw.main;
      roundRectPath(ctx, -4, 14, 14.5, 6.5, 3);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#FFFFFF';
      roundRectPath(ctx, -4, 18.5, 15, 2.5, 1.2);
      ctx.fill();
      ctx.restore();

      ctx.save();
      ctx.translate(2, -39);
      const celebrateArm = celebrateProgress > 0 ? -2.2 : 0;
      ctx.rotate(isMoving ? stride * 0.55 : celebrateArm - 0.12);
      ctx.fillStyle = hw.main;
      ctx.strokeStyle = ink;
      ctx.lineWidth = 2.2;
      roundRectPath(ctx, -3.8, 0, 7.6, 14, 3.8);
      ctx.fill();
      ctx.stroke();

      ctx.save();
      ctx.translate(3, 10);
      ctx.rotate(-0.25);
      ctx.fillStyle = '#5B5CE6';
      roundRectPath(ctx, -5, -7, 11, 14, 2.2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(3.5, -5.5, 2, 11);
      ctx.restore();

      ctx.fillStyle = skinHex;
      ctx.beginPath();
      ctx.arc(0.5, 15.5, 3.7, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();

      ctx.fillStyle = skinHex;
      ctx.strokeStyle = ink;
      ctx.lineWidth = 2.2;
      roundRectPath(ctx, -4.2, -48, 8.4, 7, 3);
      ctx.fill();
      ctx.stroke();

      ctx.save();
      ctx.translate(0, -45);
      const headTilt = isMoving ? Math.sin(time * 13.5) * 0.06 : Math.sin(time * 1.5) * 0.05;
      ctx.rotate(headTilt);
      drawVectorCartoonHead(ctx, {
        mode: 'runner',
        traits,
        time,
        showHeadwear: true,
        nonAiPortraitCanvas
      });
      ctx.restore();

      ctx.restore();
    }

export function drawMotorcycleTourer25D(ctx, {
      time,
      isMoving,
      isNight,
      celebrateProgress,
      traits,
      nonAiPortraitCanvas = null,
      aiImage = null,
      useAiHead = false
    }) {
      if (useAiHead && aiImage?.canvas) {
        drawFullBodyAiCharacter25D(ctx, {
          aiSpriteObj: aiImage,
          mode: 'motorcycle',
          time,
          isMoving,
          celebrateProgress
        });
        return;
      }

      const skinHex = traits?.skinHex || '#E8B084';
      const hw = HEADWEAR_PALETTE.find((h) => h.id === (traits?.headwearColorId || 'orange')) || HEADWEAR_PALETTE[0];
      const ink = '#1E1B38';
      const wheelSpin = isMoving ? time * 16 : time * 1.2;
      const suspensionBounce = isMoving
        ? Math.sin(time * 24) * 1.5
        : celebrateProgress > 0
        ? Math.sin(celebrateProgress * Math.PI) * 14
        : Math.sin(time * 3.0) * 0.9;

      ctx.save();
      ctx.translate(0, -suspensionBounce);
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';

      if (isNight || isMoving) {
        const beamGrad = ctx.createLinearGradient(28, -22, 86, -14);
        beamGrad.addColorStop(0, 'rgba(254, 240, 138, 0.55)');
        beamGrad.addColorStop(1, 'rgba(254, 240, 138, 0)');
        ctx.fillStyle = beamGrad;
        ctx.beginPath();
        ctx.moveTo(28, -24);
        ctx.lineTo(86, -38);
        ctx.lineTo(86, 2);
        ctx.lineTo(28, -18);
        ctx.closePath();
        ctx.fill();
      }

      ctx.save();
      ctx.translate(-3, -24);
      ctx.rotate(0.24);

      ctx.fillStyle = hw.main;
      ctx.strokeStyle = ink;
      ctx.lineWidth = 2.3;
      roundRectPath(ctx, -9, -22, 18, 22, 6);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#2563EB';
      roundRectPath(ctx, -14, -20, 7, 16, 3.5);
      ctx.fill();
      ctx.stroke();

      ctx.save();
      ctx.translate(3, -17);
      ctx.rotate(-0.82);
      ctx.fillStyle = hw.main;
      roundRectPath(ctx, -3, 0, 6.5, 17, 3.2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = skinHex;
      ctx.beginPath();
      ctx.arc(0, 18, 3.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();

      ctx.fillStyle = skinHex;
      roundRectPath(ctx, -3.5, -27, 7, 6, 2.5);
      ctx.fill();
      ctx.stroke();

      ctx.save();
      ctx.translate(1, -24);
      ctx.rotate(-0.18);
      drawVectorCartoonHead(ctx, {
        mode: 'motorcycle',
        traits,
        time,
        showHeadwear: true,
        nonAiPortraitCanvas
      });
      ctx.restore();

      ctx.restore();

      const drawWheel = (wx, wy) => {
        ctx.save();
        ctx.translate(wx, wy);

        ctx.fillStyle = '#18181B';
        ctx.strokeStyle = ink;
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.arc(0, 0, 12.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = '#E2E8F0';
        ctx.beginPath();
        ctx.arc(0, 0, 7.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        ctx.rotate(wheelSpin);
        ctx.strokeStyle = '#64748B';
        ctx.lineWidth = 1.4;
        for (let s = 0; s < 4; s++) {
          ctx.rotate(Math.PI / 4);
          ctx.beginPath();
          ctx.moveTo(-7, 0);
          ctx.lineTo(7, 0);
          ctx.stroke();
        }

        ctx.fillStyle = '#5B5CE6';
        ctx.beginPath();
        ctx.arc(0, 0, 2.5, 0, Math.PI * 2);
        ctx.fill();

        ctx.restore();
      };

      drawWheel(-21, -12.5);
      drawWheel(22, -12.5);

      ctx.fillStyle = '#94A3B8';
      ctx.strokeStyle = ink;
      ctx.lineWidth = 2.1;
      roundRectPath(ctx, -27, -16, 22, 5.5, 2.7);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#334155';
      roundRectPath(ctx, -8, -21, 17, 11, 3.5);
      ctx.fill();
      ctx.stroke();

      const bodyGrad = ctx.createLinearGradient(-22, -32, 26, -14);
      bodyGrad.addColorStop(0, '#4F46E5');
      bodyGrad.addColorStop(0.55, '#6366F1');
      bodyGrad.addColorStop(1, '#818CF8');

      ctx.fillStyle = bodyGrad;
      ctx.strokeStyle = ink;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(-25, -23);
      ctx.lineTo(-10, -23);
      ctx.quadraticCurveTo(-2, -32, 11, -30);
      ctx.lineTo(25, -24);
      ctx.lineTo(23, -16);
      ctx.lineTo(-18, -17);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#1E293B';
      roundRectPath(ctx, -7, -23, 8, 12, 3.5);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = hw.main;
      roundRectPath(ctx, -6, -12.5, 11, 5, 2.5);
      ctx.fill();
      ctx.stroke();

      ctx.strokeStyle = '#E2E8F0';
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.moveTo(15, -28);
      ctx.lineTo(22, -12.5);
      ctx.stroke();
      ctx.strokeStyle = ink;
      ctx.lineWidth = 1.4;
      ctx.stroke();

      ctx.fillStyle = 'rgba(186, 230, 253, 0.72)';
      ctx.strokeStyle = ink;
      ctx.lineWidth = 2.0;
      ctx.beginPath();
      ctx.moveTo(13, -29);
      ctx.lineTo(19, -37);
      ctx.lineTo(23, -27);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#FEF08A';
      ctx.beginPath();
      ctx.arc(26.5, -21, 3.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.restore();
    }
