const SVG_NS = 'http://www.w3.org/2000/svg';

function svgEl(tag, attrs = {}) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attrs)) {
    node.setAttribute(key, String(value));
  }
  return node;
}

function createBaseSvg(viewBox, size, label) {
  const svg = svgEl('svg', {
    viewBox,
    width: size,
    height: size,
    fill: 'none',
    stroke: 'currentColor',
    'stroke-width': '1.8',
    'stroke-linecap': 'round',
    'stroke-linejoin': 'round',
  });
  if (label) {
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', label);
  } else {
    svg.setAttribute('aria-hidden', 'true');
  }
  return svg;
}

export function createEquipmentIcon(equipmentType, size = 28, label = '') {
  const svg = createBaseSvg('0 0 32 32', size, label);

  switch (equipmentType) {
    case 'wellhead': {
      // Christmas tree wellhead: vertical stem, lower casing flange, master/wing valves, top cap
      svg.append(
        svgEl('line', { x1: 16, y1: 4, x2: 16, y2: 28 }),
        svgEl('line', { x1: 8, y1: 28, x2: 24, y2: 28 }),
        svgEl('line', { x1: 10, y1: 23, x2: 22, y2: 23 }),
        svgEl('line', { x1: 7, y1: 12, x2: 25, y2: 12 }),
        svgEl('polygon', { points: '12,7 20,7 16,12' }),
        svgEl('polygon', { points: '12,17 20,17 16,12' }),
        svgEl('circle', { cx: 16, cy: 5, r: 1.8 }),
        svgEl('line', { x1: 25, y1: 10, x2: 25, y2: 14 })
      );
      break;
    }
    case 'separator': {
      // Horizontal/vertical scrubber vessel with internals & mist pad
      svg.append(
        svgEl('rect', { x: 4, y: 9, width: 24, height: 14, rx: 6 }),
        svgEl('line', { x1: 12, y1: 10, x2: 12, y2: 22, 'stroke-dasharray': '2 2' }),
        svgEl('line', { x1: 16, y1: 5, x2: 16, y2: 9 }),
        svgEl('line', { x1: 2, y1: 16, x2: 4, y2: 16 }),
        svgEl('line', { x1: 28, y1: 16, x2: 30, y2: 16 }),
        svgEl('line', { x1: 20, y1: 23, x2: 20, y2: 27 })
      );
      break;
    }
    case 'compressor': {
      // P&ID centrifugal compressor trapezoid converging in flow direction
      svg.append(
        svgEl('polygon', { points: '7,6 25,11 25,21 7,26' }),
        svgEl('line', { x1: 2, y1: 16, x2: 7, y2: 16 }),
        svgEl('line', { x1: 25, y1: 16, x2: 30, y2: 16 }),
        svgEl('circle', { cx: 15, cy: 16, r: 3 })
      );
      break;
    }
    case 'pump': {
      // P&ID centrifugal pump: circle with inscribed discharge triangle & baseplate
      svg.append(
        svgEl('circle', { cx: 16, cy: 15, r: 9 }),
        svgEl('polygon', { points: '12,10 23,15 12,20' }),
        svgEl('line', { x1: 9, y1: 27, x2: 23, y2: 27 }),
        svgEl('line', { x1: 12, y1: 24, x2: 10, y2: 27 }),
        svgEl('line', { x1: 20, y1: 24, x2: 22, y2: 27 })
      );
      break;
    }
    case 'cooler': {
      // Shell-and-tube cooler / heat exchanger: circle with serpentine coil
      svg.append(
        svgEl('circle', { cx: 16, cy: 16, r: 10 }),
        svgEl('polyline', { points: '5,16 11,16 14,10 18,22 21,16 27,16' }),
        svgEl('line', { x1: 16, y1: 3, x2: 16, y2: 6 }),
        svgEl('line', { x1: 16, y1: 26, x2: 16, y2: 29 })
      );
      break;
    }
    case 'valve': {
      // Bowtie ESD / control valve with actuator stem & top diaphragm
      svg.append(
        svgEl('polygon', { points: '5,11 16,18 5,25' }),
        svgEl('polygon', { points: '27,11 16,18 27,25' }),
        svgEl('line', { x1: 16, y1: 18, x2: 16, y2: 9 }),
        svgEl('path', { d: 'M10 9 A6 6 0 0 1 22 9 Z' })
      );
      break;
    }
    case 'vessel': {
      // Vertical pressure vessel / process drum on skirt/legs
      svg.append(
        svgEl('rect', { x: 9, y: 5, width: 14, height: 20, rx: 6 }),
        svgEl('line', { x1: 9, y1: 15, x2: 23, y2: 15, 'stroke-dasharray': '2.5 2' }),
        svgEl('line', { x1: 12, y1: 25, x2: 10, y2: 29 }),
        svgEl('line', { x1: 20, y1: 25, x2: 22, y2: 29 }),
        svgEl('line', { x1: 5, y1: 11, x2: 9, y2: 11 }),
        svgEl('line', { x1: 23, y1: 19, x2: 27, y2: 19 })
      );
      break;
    }
    case 'driver':
    default: {
      // Motor / Gas Turbine Driver symbol: circle + 'M' / shaft + stator fins
      svg.append(
        svgEl('circle', { cx: 16, cy: 16, r: 9.5 }),
        svgEl('polyline', { points: '11.5,20 11.5,12 16,16.5 20.5,12 20.5,20' }),
        svgEl('line', { x1: 25.5, y1: 16, x2: 30, y2: 16 }),
        svgEl('line', { x1: 2, y1: 16, x2: 6.5, y2: 16 })
      );
      break;
    }
  }

  return svg;
}

export function createFlowArrowIcon(size = 16) {
  const svg = createBaseSvg('0 0 16 16', size, '');
  svg.append(
    svgEl('line', { x1: 1, y1: 8, x2: 13, y2: 8 }),
    svgEl('polyline', { points: '9,4 14,8 9,12' })
  );
  return svg;
}

export function createThemeIcon(theme) {
  const svg = createBaseSvg('0 0 24 24', 16, '');
  if (theme === 'dark') {
    svg.append(
      svgEl('circle', { cx: 12, cy: 12, r: 4.5 }),
      svgEl('line', { x1: 12, y1: 2, x2: 12, y2: 5 }),
      svgEl('line', { x1: 12, y1: 19, x2: 12, y2: 22 }),
      svgEl('line', { x1: 2, y1: 12, x2: 5, y2: 12 }),
      svgEl('line', { x1: 19, y1: 12, x2: 22, y2: 12 }),
      svgEl('line', { x1: 4.9, y1: 4.9, x2: 7, y2: 7 }),
      svgEl('line', { x1: 17, y1: 17, x2: 19.1, y2: 19.1 }),
      svgEl('line', { x1: 17, y1: 7, x2: 19.1, y2: 4.9 }),
      svgEl('line', { x1: 4.9, y1: 19.1, x2: 7, y2: 17 })
    );
  } else {
    svg.append(
      svgEl('path', { d: 'M20.5 14.5A8.5 8.5 0 0 1 9.5 3.5a8.5 8.5 0 1 0 11 11z' })
    );
  }
  return svg;
}

export function createCloseIcon() {
  const svg = createBaseSvg('0 0 20 20', 16, '');
  svg.append(
    svgEl('line', { x1: 5, y1: 5, x2: 15, y2: 15 }),
    svgEl('line', { x1: 15, y1: 5, x2: 5, y2: 15 })
  );
  return svg;
}
