export const SEGMENT_LENGTH = 200;
export const RUMBLE_LENGTH = 3;

/**
 * Edit this array to customize the course:
 * - length: number of road segments in this section
 * - curve:  horizontal bend (- = left, 0 = straight, + = right)
 * - hill:   vertical elevation change (- = downhill, 0 = flat, + = uphill)
 * - props:  'none' | 'trees' | 'poles' | 'both'
 */
export const TRACK_DATA = [
  { length: 45, curve: 0,    hill: 0,   props: 'poles' },
  { length: 65, curve: 1.8,  hill: 14,  props: 'trees' },
  { length: 45, curve: 0,    hill: -14, props: 'poles' },
  { length: 75, curve: -2.2, hill: 0,   props: 'trees' },
  { length: 55, curve: 1.4,  hill: 18,  props: 'both'  },
  { length: 55, curve: -1.6, hill: -18, props: 'trees' },
  { length: 50, curve: 0,    hill: 0,   props: 'poles' },
];

const HILL_UNIT = 80;

function easeIn(a, b, percent) {
  return a + (b - a) * Math.pow(percent, 2);
}

function easeOut(a, b, percent) {
  return a + (b - a) * (1 - Math.pow(1 - percent, 2));
}

function easeInOut(a, b, percent) {
  return a + (b - a) * (-Math.cos(percent * Math.PI) / 2 + 0.5);
}

export function buildTrack(sections = TRACK_DATA) {
  const segments = [];
  let currentY = 0;

  const appendSection = (section) => {
    const { length, curve = 0, hill = 0, props = 'none' } = section;
    const enter = Math.floor(length * 0.2);
    const exit = Math.floor(length * 0.2);
    const hold = length - enter - exit;

    const startY = currentY;
    const endY = startY + hill * HILL_UNIT;

    for (let i = 0; i < length; i++) {
      const index = segments.length;

      // Smooth curve entry and exit
      let segCurve = curve;
      if (i < enter && enter > 0) {
        segCurve = easeIn(0, curve, i / enter);
      } else if (i >= enter + hold && exit > 0) {
        segCurve = easeOut(curve, 0, (i - enter - hold) / exit);
      }

      // Smooth hill elevation
      const prevY = i === 0 ? startY : easeInOut(startY, endY, i / length);
      const nextY = easeInOut(startY, endY, (i + 1) / length);

      // Roadside objects spaced along the section
      const sprites = [];
      if (props === 'trees' && i % 6 === 0) {
        sprites.push({ type: 'tree', offset: -1.55 });
        sprites.push({ type: 'tree', offset: 1.55 });
      } else if (props === 'poles' && i % 8 === 0) {
        sprites.push({ type: 'pole', offset: -1.25 });
        sprites.push({ type: 'pole', offset: 1.25 });
      } else if (props === 'both' && i % 5 === 0) {
        if (i % 10 === 0) {
          sprites.push({ type: 'pole', offset: -1.25 });
          sprites.push({ type: 'tree', offset: 1.6 });
        } else {
          sprites.push({ type: 'tree', offset: -1.6 });
          sprites.push({ type: 'pole', offset: 1.25 });
        }
      }

      segments.push({
        index,
        curve: segCurve,
        color: Math.floor(index / RUMBLE_LENGTH) % 2 === 0 ? 'light' : 'dark',
        sprites,
        clip: 0,
        p1: {
          world: { x: 0, y: prevY, z: index * SEGMENT_LENGTH },
          screen: { x: 0, y: 0, w: 0, scale: 0 },
        },
        p2: {
          world: { x: 0, y: nextY, z: (index + 1) * SEGMENT_LENGTH },
          screen: { x: 0, y: 0, w: 0, scale: 0 },
        },
      });
    }

    currentY = endY;
  };

  for (const section of sections) {
    appendSection(section);
  }

  // Automatically bring elevation back to 0 if edited sections don't balance out
  if (Math.abs(currentY) > 1) {
    appendSection({
      length: 40,
      curve: 0,
      hill: -currentY / HILL_UNIT,
      props: 'poles',
    });
  }

  return {
    segments,
    trackLength: segments.length * SEGMENT_LENGTH,
  };
}