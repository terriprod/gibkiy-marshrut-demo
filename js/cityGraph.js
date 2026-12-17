/**
 * City Road Graph for "Гибкий маршрут РФ" Demo
 * Typical Russian small/mono-city (~38,000 residents) + 2 outlying villages.
 * Logical coordinate space: 1000 x 680.
 */

export const MAP_WIDTH = 1000;
export const MAP_HEIGHT = 680;

// Visual landmarks & map geometry (parks, water, blocks)
export const MAP_FEATURES = {
  river: [
    [0, 520],
    [140, 500],
    [290, 470],
    [450, 455],
    [600, 430],
    [735, 380],
    [850, 320],
    [1000, 290]
  ],
  parks: [
    { name: 'Парк Победы', points: [[225, 195], [320, 195], [320, 275], [225, 275]] },
    { name: 'Сквер Металлургов', points: [[395, 515], [495, 515], [495, 585], [395, 585]] },
    { name: 'Сосновый бор', points: [[765, 70], [960, 70], [960, 130], [790, 145]] },
    { name: 'Роща', points: [[760, 450], [870, 420], [890, 495], [775, 515]] }
  ],
  cityBlocks: [
    [95, 95, 90, 65], [205, 95, 110, 65], [340, 95, 115, 65], [480, 95, 115, 65], [620, 95, 90, 65],
    [95, 185, 100, 75], [340, 185, 115, 75], [480, 185, 115, 75], [620, 185, 90, 75],
    [95, 290, 100, 70], [215, 290, 105, 70], [340, 290, 115, 70], [480, 290, 115, 70], [620, 290, 85, 65],
    [105, 385, 95, 55], [225, 385, 100, 50], [345, 385, 105, 45], [480, 380, 105, 40],
    // South bank (industrial & depot)
    [120, 540, 115, 75], [260, 530, 115, 85], [520, 500, 165, 95]
  ],
  industrialZone: { x: 515, y: 492, w: 185, h: 115, label: 'ПРОМЗОНА «СТАЛЬМАШ»' },
  villages: [
    { x: 910, y: 185, r: 58, label: 'с. Берёзовка' },
    { x: 905, y: 585, r: 58, label: 'дер. Ключи' }
  ]
};

// Graph nodes: intersections + virtual stops
export const GRAPH_NODES = {
  // Row 1 (North - ул. Мира)
  n1: { id: 'n1', x: 80, y: 80 },
  n2: { id: 'n2', x: 200, y: 80 },
  n3: { id: 'n3', x: 330, y: 80 },
  n4: { id: 'n4', x: 470, y: 80 },
  n5: { id: 'n5', x: 610, y: 80 },
  n6: { id: 'n6', x: 725, y: 85 },

  // Row 2 (пр. Ленина)
  n7: { id: 'n7', x: 80, y: 175 },
  n8: { id: 'n8', x: 205, y: 175 },
  n9: { id: 'n9', x: 330, y: 175 },
  n10: { id: 'n10', x: 470, y: 175 },
  n11: { id: 'n11', x: 610, y: 175 },
  n12: { id: 'n12', x: 725, y: 180 },

  // Row 3 (ул. Советская)
  n13: { id: 'n13', x: 80, y: 280 },
  n14: { id: 'n14', x: 205, y: 280 },
  n15: { id: 'n15', x: 330, y: 280 },
  n16: { id: 'n16', x: 470, y: 280 },
  n17: { id: 'n17', x: 610, y: 280 },
  n18: { id: 'n18', x: 720, y: 275 },

  // Row 4 (Набережная / ул. Вокзальная)
  n19: { id: 'n19', x: 85, y: 375 },
  n20: { id: 'n20', x: 210, y: 375 },
  n21: { id: 'n21', x: 335, y: 375 },
  n22: { id: 'n22', x: 470, y: 370 },
  n23: { id: 'n23', x: 605, y: 355 },
  n24: { id: 'n24', x: 710, y: 340 },

  // Bridges & South Bank (ул. Заводская / Транспортная)
  n25: { id: 'n25', x: 225, y: 515 }, // West bridge south end
  n26: { id: 'n26', x: 375, y: 500 }, // Central bridge south end
  n27: { id: 'n27', x: 515, y: 485 }, // Plant north entrance
  n28: { id: 'n28', x: 695, y: 465 }, // East industrial / rural junction
  n29: { id: 'n29', x: 225, y: 610 }, // МАТП depot
  n30: { id: 'n30', x: 375, y: 605 },
  n31: { id: 'n31', x: 590, y: 605 }, // Plant KPP-1
  n32: { id: 'n32', x: 725, y: 585 },

  // Rural highway nodes
  n33: { id: 'n33', x: 825, y: 185 }, // Road to Berezovka
  n34: { id: 'n34', x: 910, y: 185 }, // с. Берёзовка (ФАП)
  n35: { id: 'n35', x: 815, y: 585 }, // Road to Klyuchi
  n36: { id: 'n36', x: 905, y: 585 }, // дер. Ключи
  n37: { id: 'n37', x: 805, y: 390 }  // East rural bridge link
};

// Edges with street name, road class ('arterial' | 'street' | 'rural' | 'bridge'), and speed multiplier
export const GRAPH_EDGES = [
  // Row 1 - ул. Мира
  ['n1', 'n2', 'ул. Мира', 'street'],
  ['n2', 'n3', 'ул. Мира', 'street'],
  ['n3', 'n4', 'ул. Мира', 'street'],
  ['n4', 'n5', 'ул. Мира', 'street'],
  ['n5', 'n6', 'ул. Мира', 'street'],

  // Row 2 - пр. Ленина (main avenue)
  ['n7', 'n8', 'пр. Ленина', 'arterial'],
  ['n8', 'n9', 'пр. Ленина', 'arterial'],
  ['n9', 'n10', 'пр. Ленина', 'arterial'],
  ['n10', 'n11', 'пр. Ленина', 'arterial'],
  ['n11', 'n12', 'пр. Ленина', 'arterial'],

  // Row 3 - ул. Советская
  ['n13', 'n14', 'ул. Советская', 'arterial'],
  ['n14', 'n15', 'ул. Советская', 'arterial'],
  ['n15', 'n16', 'ул. Советская', 'arterial'],
  ['n16', 'n17', 'ул. Советская', 'arterial'],
  ['n17', 'n18', 'ул. Советская', 'street'],

  // Row 4 - Набережная
  ['n19', 'n20', 'ул. Вокзальная', 'street'],
  ['n20', 'n21', 'Набережная', 'street'],
  ['n21', 'n22', 'Набережная', 'arterial'],
  ['n22', 'n23', 'Набережная', 'street'],
  ['n23', 'n24', 'Набережная', 'street'],

  // Verticals
  ['n1', 'n7', 'ул. Северная', 'street'],
  ['n7', 'n13', 'ул. Северная', 'street'],
  ['n13', 'n19', 'ул. Вокзальная', 'street'],

  ['n2', 'n8', 'ул. Строителей', 'street'],
  ['n8', 'n14', 'ул. Строителей', 'street'],
  ['n14', 'n20', 'ул. Строителей', 'street'],

  ['n3', 'n9', 'Школьный пер.', 'street'],
  ['n9', 'n15', 'Школьный пер.', 'street'],
  ['n15', 'n21', 'ул. Центральная', 'arterial'],

  ['n4', 'n10', 'бул. Победы', 'arterial'],
  ['n10', 'n16', 'бул. Победы', 'arterial'],
  ['n16', 'n22', 'бул. Победы', 'arterial'],

  ['n5', 'n11', 'ул. Гагарина', 'street'],
  ['n11', 'n17', 'ул. Гагарина', 'street'],
  ['n17', 'n23', 'ул. Гагарина', 'street'],

  ['n6', 'n12', 'Восточный пр.', 'street'],
  ['n12', 'n18', 'Восточный пр.', 'street'],
  ['n18', 'n24', 'Восточный пр.', 'street'],

  // Bridges across the river
  ['n20', 'n25', 'Западный мост', 'bridge'],
  ['n22', 'n27', 'Центральный мост', 'bridge'],
  ['n24', 'n37', 'Восточный мост', 'bridge'],

  // South Bank roads
  ['n25', 'n26', 'ул. Заводская', 'arterial'],
  ['n26', 'n27', 'ул. Заводская', 'arterial'],
  ['n27', 'n28', 'ул. Заводская', 'arterial'],
  ['n28', 'n37', 'Заречное шоссе', 'rural'],

  ['n25', 'n29', 'ул. Транспортная', 'street'],
  ['n26', 'n30', 'пр. Металлургов', 'street'],
  ['n29', 'n30', 'ул. Транспортная', 'street'],
  ['n30', 'n31', 'Южный проезд', 'street'],
  ['n27', 'n31', 'Заводской проезд', 'street'],
  ['n31', 'n32', 'Южный проезд', 'street'],
  ['n28', 'n32', 'Восточный обход', 'street'],

  // Rural highways to outlying villages
  ['n12', 'n33', 'Берёзовское шоссе', 'rural'],
  ['n33', 'n34', 'Берёзовское шоссе', 'rural'],
  ['n37', 'n33', 'Лесная дорога', 'rural'],
  ['n32', 'n35', 'Ключевской тракт', 'rural'],
  ['n35', 'n36', 'Ключевской тракт', 'rural'],
  ['n28', 'n35', 'Ключевской тракт', 'rural']
];

// Virtual Stops (Виртуальные остановки)
export const VIRTUAL_STOPS = [
  {
    id: 'north',
    nodeId: 'n2',
    name: 'мкр. Северный',
    shortName: 'Северный',
    address: 'ул. Мира, 14',
    zone: 'city',
    icon: 'home',
    walkMeters: 210,
    walkMins: 3
  },
  {
    id: 'clinic',
    nodeId: 'n9',
    name: 'Центральная поликлиника',
    shortName: 'Поликлиника',
    address: 'пр. Ленина, 42',
    zone: 'city',
    icon: 'medical',
    walkMeters: 140,
    walkMins: 2
  },
  {
    id: 'school',
    nodeId: 'n4',
    name: 'Школа № 3 и ФОК',
    shortName: 'Школа № 3',
    address: 'бул. Победы, 12',
    zone: 'city',
    icon: 'school',
    walkMeters: 180,
    walkMins: 2
  },
  {
    id: 'college',
    nodeId: 'n11',
    name: 'Колледж и Технопарк',
    shortName: 'Технопарк',
    address: 'ул. Гагарина, 25',
    zone: 'city',
    icon: 'tech',
    walkMeters: 230,
    walkMins: 3
  },
  {
    id: 'center',
    nodeId: 'n16',
    name: 'МФЦ «Мои документы»',
    shortName: 'МФЦ / Центр',
    address: 'ул. Советская, 1',
    zone: 'city',
    icon: 'gov',
    walkMeters: 120,
    walkMins: 2
  },
  {
    id: 'mall',
    nodeId: 'n14',
    name: 'ТЦ «Заря» и Рынок',
    shortName: 'ТЦ «Заря»',
    address: 'ул. Советская, 48',
    zone: 'city',
    icon: 'shop',
    walkMeters: 190,
    walkMins: 3
  },
  {
    id: 'station',
    nodeId: 'n19',
    name: 'Ж/Д Вокзал',
    shortName: 'Ж/Д Вокзал',
    address: 'ул. Вокзальная, 2',
    zone: 'city',
    icon: 'train',
    walkMeters: 150,
    walkMins: 2
  },
  {
    id: 'east_res',
    nodeId: 'n23',
    name: 'мкр. Заречный',
    shortName: 'Заречный',
    address: 'Набережная, 19',
    zone: 'city',
    icon: 'home',
    walkMeters: 260,
    walkMins: 4
  },
  {
    id: 'plant',
    nodeId: 'n31',
    name: 'Завод «Стальмаш» (КПП-1)',
    shortName: 'Завод КПП-1',
    address: 'ул. Заводская, 1',
    zone: 'industrial',
    icon: 'factory',
    walkMeters: 160,
    walkMins: 2
  },
  {
    id: 'depot',
    nodeId: 'n29',
    name: 'Автостанция МАТП',
    shortName: 'Автостанция',
    address: 'ул. Транспортная, 10',
    zone: 'industrial',
    icon: 'bus',
    walkMeters: 140,
    walkMins: 2
  },
  {
    id: 'berezovka',
    nodeId: 'n34',
    name: 'с. Берёзовка (ФАП)',
    shortName: 'с. Берёзовка',
    address: 'Берёзовское ш., 7 км',
    zone: 'village',
    icon: 'village',
    walkMeters: 110,
    walkMins: 2
  },
  {
    id: 'klyuchi',
    nodeId: 'n36',
    name: 'дер. Ключи',
    shortName: 'дер. Ключи',
    address: 'Ключевской тракт, 9 км',
    zone: 'village',
    icon: 'village',
    walkMeters: 130,
    walkMins: 2
  }
];

export const STOP_BY_ID = Object.fromEntries(VIRTUAL_STOPS.map(s => [s.id, s]));
export const STOP_BY_NODE = Object.fromEntries(VIRTUAL_STOPS.map(s => [s.nodeId, s]));

// Build adjacency list with Euclidean distance + speed weighting
export const ADJACENCY = {};
for (const id of Object.keys(GRAPH_NODES)) {
  ADJACENCY[id] = [];
}

for (const [u, v, street, roadClass] of GRAPH_EDGES) {
  const a = GRAPH_NODES[u];
  const b = GRAPH_NODES[v];
  const dist = Math.hypot(b.x - a.x, b.y - a.y);
  const speedFactor = roadClass === 'arterial' ? 0.85 : roadClass === 'rural' ? 0.8 : roadClass === 'bridge' ? 0.9 : 1.0;
  const cost = dist * speedFactor;
  ADJACENCY[u].push({ to: v, dist, cost, street, roadClass });
  ADJACENCY[v].push({ to: u, dist, cost, street, roadClass });
}

/**
 * Shortest path between two graph nodes using Dijkstra.
 * Returns { nodes: string[], totalDist: number, totalCost: number, segments: Array }
 */
export function findShortestPath(startId, endId) {
  if (startId === endId) {
    return { nodes: [startId], totalDist: 0, totalCost: 0, segments: [] };
  }

  const dist = {};
  const prev = {};
  const prevEdge = {};
  const visited = new Set();

  for (const id of Object.keys(GRAPH_NODES)) {
    dist[id] = Infinity;
  }
  dist[startId] = 0;

  while (true) {
    let u = null;
    let best = Infinity;
    for (const id of Object.keys(GRAPH_NODES)) {
      if (!visited.has(id) && dist[id] < best) {
        best = dist[id];
        u = id;
      }
    }
    if (u === null || u === endId) break;
    visited.add(u);

    for (const edge of ADJACENCY[u]) {
      if (visited.has(edge.to)) continue;
      const alt = dist[u] + edge.cost;
      if (alt < dist[edge.to]) {
        dist[edge.to] = alt;
        prev[edge.to] = u;
        prevEdge[edge.to] = edge;
      }
    }
  }

  if (dist[endId] === Infinity) {
    return { nodes: [startId], totalDist: 0, totalCost: Infinity, segments: [] };
  }

  const nodes = [];
  const segments = [];
  let curr = endId;
  while (curr !== undefined) {
    nodes.unshift(curr);
    if (prev[curr] !== undefined) {
      const e = prevEdge[curr];
      segments.unshift({
        from: prev[curr],
        to: curr,
        dist: e.dist,
        street: e.street,
        roadClass: e.roadClass
      });
    }
    curr = prev[curr];
  }

  const totalDist = segments.reduce((acc, s) => acc + s.dist, 0);
  return { nodes, totalDist, totalCost: dist[endId], segments };
}

/**
 * Find nearest graph node to an arbitrary (x, y) point.
 */
export function findNearestNode(x, y) {
  let bestId = 'n16';
  let bestD = Infinity;
  for (const node of Object.values(GRAPH_NODES)) {
    const d = Math.hypot(node.x - x, node.y - y);
    if (d < bestD) {
      bestD = d;
      bestId = node.id;
    }
  }
  return bestId;
}

/**
 * Convert logical map pixels into human-readable meters / minutes.
 * Scale: 100 px ≈ 950 m (so a ~900px span ≈ 8.5 km small city + suburbs).
 */
export function pxToMeters(px) {
  return Math.round(px * 9.5);
}

export function pxToMinutes(px, speedPxPerSec = 52) {
  // Real-world ETA mapping: 100 px ≈ 1.6 minutes in small city traffic
  return Math.max(1, Math.round((px / 100) * 1.65));
}

/**
 * Compute turn maneuver icon & Russian instruction between two segments.
 */
export function computeManeuver(prevSeg, nextSeg) {
  if (!nextSeg) {
    return { icon: 'flag', label: 'Прибытие на остановку' };
  }
  if (!prevSeg) {
    return { icon: 'straight', label: `Прямо по ${nextSeg.street}` };
  }
  const a = GRAPH_NODES[prevSeg.from];
  const b = GRAPH_NODES[prevSeg.to];
  const c = GRAPH_NODES[nextSeg.to];

  const v1x = b.x - a.x;
  const v1y = b.y - a.y;
  const v2x = c.x - b.x;
  const v2y = c.y - b.y;

  const cross = v1x * v2y - v1y * v2x;
  const dot = v1x * v2x + v1y * v2y;
  const angle = Math.atan2(cross, dot) * (180 / Math.PI);

  if (Math.abs(angle) < 28) {
    return { icon: 'straight', label: `Прямо на ${nextSeg.street}` };
  }
  if (Math.abs(angle) > 152) {
    return { icon: 'uturn', label: `Разворот на ${nextSeg.street}` };
  }
  // In screen coordinates (Y down): cross > 0 is right turn, cross < 0 is left turn
  if (angle > 0) {
    return { icon: 'right', label: `Направо на ${nextSeg.street}` };
  }
  return { icon: 'left', label: `Налево на ${nextSeg.street}` };
}
