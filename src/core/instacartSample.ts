/**
 * The sample the app opens with: one year (2027E) of the "Instacart Operating Model" spreadsheet, whose
 * columns run 2026E–2031E. Orders, order value and take rate grow from their 2026E values; revenue
 * comes from GTV; the cost lines are the sheet's, each a share of GTV or of revenue.
 *
 * Figures are the sheet's, in whole dollars (the sheet is in $ millions). Its footnote: "2026E base year
 * calibrated to Morgan Stanley estimates (10/29/26)."
 */
import type { Corner, Document, Node, Note, NoteAttachment, NoteColor, NumberUnit, Position, TextBlock } from './document'

// ---------- nodes ----------

const value = (id: string, label: string, v: number, unit?: NumberUnit): Node =>
  unit ? { id, label, kind: 'number', value: v, unit } : { id, label, kind: 'number', value: v }
const formula = (id: string, label: string, f: string): Node => ({ id, label, kind: 'number', value: null, formula: f })

const nodes: Node[] = [
  formula('operating_margin', 'Operating margin', '=[[ebit]] / [[total_revenue]]'),
  formula('ebit', 'Operating profit (EBIT)', '=[[total_revenue]] - [[total_costs]]'),
  formula('total_costs', 'Total costs', '=[[cost_of_revenue]] + [[opex]] + [[sbc]] + [[d_and_a]]'),
  formula('sbc', 'Stock-based compensation', '=[[total_revenue]] * [[sbc_rate]]'),
  formula('d_and_a', 'Depreciation & amortization', '=[[total_revenue]] * [[da_rate]]'),
  value('sbc_rate', 'SBC (% of revenue)', 0.1, 'percent'),
  value('da_rate', 'D&A (% of revenue)', 0.027, 'percent'),
  formula('cost_of_revenue', 'Cost of revenue', '=[[gtv]] * [[cost_of_revenue_rate]]'),
  formula('opex', 'Operating expenses', '=[[gtv]] * [[opex_rate]]'),
  value('cost_of_revenue_rate', 'Cost of revenue (% of GTV)', 0.0255, 'percent'),
  value('opex_rate', 'Opex (% of GTV)', 0.044, 'percent'),
  formula('total_revenue', 'Total revenue', '=[[transaction_revenue]] + [[ads_revenue]]'),
  formula('transaction_revenue', 'Transaction revenue', '=[[gtv]] * [[take_rate]]'),
  formula('ads_revenue', 'Advertising & other revenue', '=[[gtv]] * [[ad_rate]]'),
  formula('take_rate', 'Take rate (% of GTV)', '=[[take_rate_2026]] + [[take_rate_change]]'),
  value('ad_rate', 'Ad rate (% of GTV)', 0.0305, 'percent'),
  formula('gtv', 'Gross transaction value (GTV)', '=[[orders]] * [[aov]]'),
  value('take_rate_2026', '2026E take rate', 0.0717, 'percent'),
  value('take_rate_change', 'Change in take rate (pp)', 0.0003, 'percent'),
  formula('orders', 'Orders', '=[[orders_2026]] * (1 + [[order_growth]])'),
  formula('aov', 'Average order value', '=[[aov_2026]] * (1 + [[aov_growth]])'),
  value('orders_2026', '2026E orders', 371e6),
  value('order_growth', 'Order growth', 0.086, 'percent'),
  value('aov_2026', '2026E average order value', 113.95, 'dollar'),
  value('aov_growth', 'Order value growth', 0.01, 'percent'),
]

// ---------- layout: a tree ----------

// Drawn as a tree from EBIT down: each node centred over its inputs, one row per level. The model isn't
// quite a tree (GTV feeds four lines; total revenue feeds SBC, D&A and the margin), so each node has one
// place below the first thing it feeds here, and its other arrows run across.
type Tree = [id: string, children?: Tree[]]
const tree: Tree = [
  'ebit',
  [
    [
      'total_revenue',
      [
        [
          'transaction_revenue',
          [
            ['take_rate', [['take_rate_2026'], ['take_rate_change']]],
            [
              'gtv',
              [
                ['orders', [['orders_2026'], ['order_growth']]],
                ['aov', [['aov_2026'], ['aov_growth']]],
              ],
            ],
          ],
        ],
        ['ads_revenue', [['ad_rate']]],
      ],
    ],
    [
      'total_costs',
      [
        ['cost_of_revenue', [['cost_of_revenue_rate']]],
        ['opex', [['opex_rate']]],
        ['sbc', [['sbc_rate']]],
        ['d_and_a', [['da_rate']]],
      ],
    ],
  ],
]

const COLUMN = 230 // wide enough for the widest node
const ROW = 150

/** Positions for a tree: leaves side by side in order, each parent centred over its children. */
function layOut(root: Tree): Record<string, Position> {
  const at: Record<string, Position> = {}
  let nextLeaf = 0
  const place = ([id, children = []]: Tree, depth: number): number => {
    const xs = children.map((child) => place(child, depth + 1))
    const x = xs.length ? (xs[0] + xs[xs.length - 1]) / 2 : nextLeaf++ * COLUMN
    at[id] = { x, y: depth * ROW }
    return x
  }
  place(root, 0)
  return at
}

const layout = layOut(tree)
// The margin sits beside EBIT, on the top row.
layout.operating_margin = { x: layout.ebit.x + COLUMN * 1.5, y: 0 }

// ---------- notes ----------

const onNode = (nodeId: string, corner: Corner): NoteAttachment => ({ kind: 'node', nodeId, corner })

type NoteSpec = {
  id: string
  title: string
  text: string
  color: NoteColor
  attachment: NoteAttachment
  /** Where the note sits when open (and, if it's free, when closed). */
  at: Position
  expanded?: boolean
}

const noteSpecs: NoteSpec[] = [
  {
    id: 'note-about',
    title: 'About this model',
    color: 'blue',
    attachment: { kind: 'free' },
    at: { x: -560, y: 0 },
    expanded: true,
    text: [
      'One year, 2027E, of the Instacart operating model spreadsheet (2026E–2031E), in whole dollars.',
      'Typed numbers are the assumptions; nodes marked = are calculated. Try changing [[order_growth]] or [[take_rate_change]] and watch the change reach [[ebit]].',
      'Revenue comes from [[gtv]]: see [[note-growth]] and [[note-take-rate]]. For costs, see [[note-costs]].',
      'The sheet’s footnote: 2026E base year calibrated to Morgan Stanley estimates (10/29/26).',
    ].join('\n'),
  },
  {
    id: 'note-growth',
    title: 'Growing from 2026E',
    color: 'green',
    attachment: onNode('orders', 'top-left'),
    at: { x: 460, y: 900 },
    text: [
      '[[orders]] and [[aov]] each start from their 2026E value and grow by one year’s rate.',
      'In the sheet, order growth slows from 8.6% (2027E) to 5% (2031E), while order value grows 1–1.5% a year.',
      'Together they make [[gtv]], which every revenue line and two of the cost lines scale with.',
      'Background: [gross merchandise volume](https://en.wikipedia.org/wiki/Gross_merchandise_volume).',
    ].join('\n'),
  },
  {
    id: 'note-take-rate',
    title: 'Take rate',
    color: 'yellow',
    attachment: onNode('take_rate', 'top-left'),
    at: { x: 0, y: 900 },
    text: [
      'The share of [[gtv]] Instacart keeps as transaction revenue: 7.17% in 2026E, then 7.2% for every year after in the sheet.',
      'Modelled as the 2026E rate plus a change in percentage points ([[take_rate_change]]), rather than a growth rate.',
      'Advertising is separate: [[ad_rate]] rises each year in the sheet, from 2.98% to 3.45%. See [retail media](https://en.wikipedia.org/wiki/Retail_media).',
    ].join('\n'),
  },
  {
    id: 'note-costs',
    title: 'What the costs scale with',
    color: 'pink',
    attachment: onNode('total_costs', 'top-right'),
    at: { x: 2600, y: 150 },
    text: [
      'The sheet’s four cost lines:',
      '• [[cost_of_revenue]] and [[opex]] are shares of [[gtv]], so they grow with orders and order value.',
      '• [[sbc]] and [[d_and_a]] are shares of [[total_revenue]].',
      'In later years of the sheet, opex falls from 4.46% of GTV (2026E) to 4.25% (2030E) and SBC from 10.5% to 8% of revenue: both lift [[operating_margin]].',
    ].join('\n'),
  },
]

// ---------- text on the canvas ----------

const texts: TextBlock[] = [
  { id: 'title', text: 'Instacart Operating Model — 2027E', position: { x: -560, y: -170 } },
  { id: 'subtitle', text: 'One year of the 2026E–2031E projections. Start with [[note-about]].', position: { x: -560, y: -120 } },
]

// ---------- the document ----------

export function instacartDocument(): Document {
  const notes: Record<string, Note> = {}
  noteSpecs.forEach((s, i) => {
    notes[s.id] = {
      id: s.id,
      number: i + 1,
      title: s.title,
      text: s.text,
      color: s.color,
      expanded: s.expanded ?? false,
      attachment: s.attachment,
      position: s.at,
      expandedPosition: s.at,
    }
  })
  return {
    model: { nodes: Object.fromEntries(nodes.map((n) => [n.id, n])), edges: {} },
    layout: { ...layout },
    notes,
    texts: Object.fromEntries(texts.map((t) => [t.id, t])),
  }
}
