/**
 * The sample the app opens with: one year (2027E) of the "Instacart Operating Model" spreadsheet, whose
 * columns run from 2023A–2025A actuals to 2026E–2031E projections. Orders, order value and take rate
 * grow from their 2026E values; revenue comes from GTV; the cost lines are the sheet's, each a share of
 * GTV or of revenue.
 *
 * Figures are the sheet's, in whole dollars (the sheet is in $ millions).
 */
import type { Corner, Document, Edge, Node, Note, NoteAttachment, NoteColor, NumberUnit, Position, TextBlock } from './document'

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

// ---------- assumptions ----------

// The typed rates above are judgement calls. Under each one sit the claims that might lead someone to
// it: specific things they expect to happen, not figures from the sheet. They don't feed a formula; a
// hand-drawn arrow from each one says what it's behind, and changing one is a prompt to rethink the rate
// above it. Notes on order growth and order value say how the claims add up, with sources.
const claim = (id: string, label: string, text: string): Node => ({ id, label, kind: 'text', value: text })

const assumptions: [Node, string][] = [
  // Orders grow because more stores are on the app and more shoppers use it.
  [value('store_growth', 'Growth in stores serviced', 0.06, 'percent'), 'order_growth'],
  [
    claim('regional_grocers', 'New retail partners', 'Regional and convenience chains add ~6,000 stores in 2027, about 6% of the ~100,000 on Instacart today'),
    'store_growth',
  ],
  [claim('retailer_loss', 'Retailer churn', 'No top-10 grocer leaves for its own delivery or a rival app in 2027'), 'store_growth'],
  [value('shopper_growth', 'Growth in # of shoppers', 0.04, 'percent'), 'order_growth'],
  // Order value grows a little: prices rise, but more orders are small, quick top-ups.
  [value('grocery_inflation', 'Grocery inflation', 0.025, 'percent'), 'aov_growth'],
  [claim('usda_forecast', 'Food price outlook', 'Food-at-home prices rise about 2.5% in 2027, in line with USDA’s 2026 forecast'), 'grocery_inflation'],
  [claim('smaller_baskets', 'Basket size', 'Small top-up orders grow faster than big weekly shops, taking ~1.5pp off order value growth'), 'aov_growth'],
  // Take rate: higher fees push it up, more members on free delivery pull it down.
  [claim('fee_increase', 'Service fees', 'Service and delivery fees rise slightly, adding ~0.1pp to take rate'), 'take_rate_change'],
  [claim('membership_growth', 'Instacart+ members', 'More orders come from members with free delivery, taking ~0.07pp back off'), 'take_rate_change'],
  // Ads: more brands buying, and ads on retailers' own sites.
  [claim('more_advertisers', 'Brand advertisers', 'More consumer brands advertise, and each spends a bit more per order'), 'ad_rate'],
  [claim('retailer_site_ads', 'Ads on retailer sites', 'More retailers run Instacart’s ads on their own websites (Carrot Ads)'), 'ad_rate'],
  // Costs: one claim behind each rate.
  [claim('shopper_pay_flat', 'Shopper pay', 'Pay per order holds steady as batching more orders per trip offsets wage pressure'), 'cost_of_revenue_rate'],
  [claim('hiring_flat', 'Headcount', 'Headcount stays about flat while GTV grows ~10%, so opex shrinks as a share of it'), 'opex_rate'],
  [claim('smaller_grants', 'Equity grants', 'New stock grants keep shrinking as large post-IPO awards finish vesting'), 'sbc_rate'],
  [claim('no_new_buildout', 'Capital spending', 'No new warehouses or big hardware roll-out, so D&A grows slower than revenue'), 'da_rate'],
]
nodes.push(...assumptions.map(([node]) => node))
const edges: Edge[] = assumptions.map(([node, to]) => ({ id: `why:${node.id}`, from: node.id, to }))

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
            ['take_rate', [['take_rate_2026'], ['take_rate_change', [['fee_increase'], ['membership_growth']]]]],
            [
              'gtv',
              [
                [
                  'orders',
                  [
                    ['orders_2026'],
                    [
                      'order_growth',
                      [['store_growth', [['regional_grocers'], ['retailer_loss']]], ['shopper_growth']],
                    ],
                  ],
                ],
                ['aov', [['aov_2026'], ['aov_growth', [['grocery_inflation', [['usda_forecast']]], ['smaller_baskets']]]]],
              ],
            ],
          ],
        ],
        ['ads_revenue', [['ad_rate', [['more_advertisers'], ['retailer_site_ads']]]]],
      ],
    ],
    [
      'total_costs',
      [
        ['cost_of_revenue', [['cost_of_revenue_rate', [['shopper_pay_flat']]]]],
        ['opex', [['opex_rate', [['hiring_flat']]]]],
        ['sbc', [['sbc_rate', [['smaller_grants']]]]],
        ['d_and_a', [['da_rate', [['no_new_buildout']]]]],
      ],
    ],
  ],
]

const COLUMN = 280 // wide enough for the widest node (a claim is up to 260px)
const ROW = 150
// Revenue matters more than costs, so costs sit off to the right, apart from it.
const COSTS_GAP = 2 * COLUMN

/**
 * Positions for a tree: leaves side by side in order, each parent centred over its children. The
 * subtree under `gapBefore` starts `gap` further right.
 */
function layOut(root: Tree, gapBefore: string, gap: number): Record<string, Position> {
  const at: Record<string, Position> = {}
  let nextLeaf = 0
  const place = ([id, children = []]: Tree, depth: number, shift: number): number => {
    if (id === gapBefore) shift += gap
    const xs = children.map((child) => place(child, depth + 1, shift))
    const x = xs.length ? (xs[0] + xs[xs.length - 1]) / 2 : nextLeaf++ * COLUMN + shift
    at[id] = { x, y: depth * ROW }
    return x
  }
  place(root, 0, 0)
  return at
}

const layout = layOut(tree, 'total_costs', COSTS_GAP)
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
      'One year, 2027E, of the Instacart operating model spreadsheet (2023A–2025A actuals, 2026E–2031E projections), in whole dollars.',
      'Typed numbers are the inputs; nodes marked = are calculated. Try changing [[order_growth]] or [[take_rate_change]] and watch the change reach [[ebit]].',
      'The bottom rows are the claims behind each judgement call, e.g. [[store_growth]] and [[shopper_growth]] behind [[order_growth]], and [[regional_grocers]] behind store growth. They don’t calculate anything: change one and ask whether the rate above it should change too. [[note-order-growth]] and [[note-order-value]] show how they add up.',
      'Revenue comes from [[gtv]]: see [[note-growth]] and [[note-take-rate]]. For costs, see [[note-costs]].',
    ].join('\n'),
  },
  {
    id: 'note-growth',
    title: 'Growing from 2026E',
    color: 'green',
    attachment: onNode('orders', 'top-left'),
    at: { x: 450, y: 1200 },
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
      'Modelled as the 2026E rate plus a change in percentage points ([[take_rate_change]]), rather than a growth rate. Higher [[fee_increase]] adds about 0.1pp and more [[membership_growth]] takes about 0.07pp back, for +0.03pp.',
      'Advertising is separate: [[ad_rate]] rises each year in the sheet, from 2.98% to 3.45%. See [retail media](https://en.wikipedia.org/wiki/Retail_media).',
    ].join('\n'),
  },
  {
    id: 'note-order-growth',
    title: 'Where order growth comes from',
    color: 'green',
    attachment: onNode('order_growth', 'top-right'),
    at: { x: layout.shopper_growth.x + COLUMN * 0.8, y: layout.shopper_growth.y },
    text: [
      'Orders grow when more stores are on the app and more people shop on it.',
      '[[store_growth]]: [[regional_grocers]] adding ~6,000 to nearly 100,000 stores is 6%, if [[retailer_loss]] holds.',
      '[[shopper_growth]] adds 4%. The two don’t simply add to 10%: many new stores’ customers already use Instacart, so together they make about 8.6%.',
      'For comparison, actual orders grew 9.2% in 2024 and 15.2% in 2025.',
    ].join('\n'),
  },
  {
    id: 'note-order-value',
    title: 'Why order value grows only 1%',
    color: 'yellow',
    attachment: onNode('aov_growth', 'top-right'),
    at: { x: layout.smaller_baskets.x + COLUMN * 0.6, y: layout.smaller_baskets.y + ROW },
    text: [
      '[[aov_growth]] = [[grocery_inflation]] minus the drag from [[smaller_baskets]]: 2.5% − 1.5% = 1%.',
      'Inflation follows the [[usda_forecast]] for 2026, assuming 2027 is similar.',
      'Basket size: in 2025 order value fell 3.5% while orders grew 15%, as more small orders came in.',
    ].join('\n'),
  },
  {
    id: 'note-source-stores',
    title: 'Source: stores on Instacart',
    color: 'blue',
    attachment: onNode('regional_grocers', 'top-right'),
    at: { x: layout.regional_grocers.x, y: layout.regional_grocers.y + ROW },
    text: [
      'Instacart says it partners with more than 2,200 retail banners, representing nearly 100,000 stores ([Instacart, FY2025 results, Feb 12 2026](https://company.instacart.com/pressreleases/instacart-announces-fourth-quarter-and-full-year-2025-financial-results)).',
      'This supports only the starting count in [[regional_grocers]]. The ~6,000 new stores is an assumption, sized to match 6% [[store_growth]].',
    ].join('\n'),
  },
  {
    id: 'note-source-inflation',
    title: 'Source: food price forecast',
    color: 'blue',
    attachment: onNode('usda_forecast', 'top-right'),
    at: { x: layout.usda_forecast.x, y: layout.usda_forecast.y + ROW },
    text: [
      'The USDA forecasts food-at-home prices rising 2.5% in 2026, below the 20-year average ([Grocery Dive, Feb 27 2026](https://www.grocerydive.com/news/food-at-home-prices-increase-2026-usda/813359/)).',
      'This supports the 2026 figure. Carrying it into 2027 in [[usda_forecast]] is an assumption.',
    ].join('\n'),
  },
  {
    id: 'note-costs',
    title: 'What the costs scale with',
    color: 'pink',
    attachment: onNode('total_costs', 'top-right'),
    at: { x: layout.da_rate.x + COLUMN * 1.2, y: 150 },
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
    model: { nodes: Object.fromEntries(nodes.map((n) => [n.id, n])), edges: Object.fromEntries(edges.map((e) => [e.id, e])) },
    layout: { ...layout },
    notes,
    texts: Object.fromEntries(texts.map((t) => [t.id, t])),
  }
}
