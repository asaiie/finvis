import type { Document } from './document'

/** The sample the app opens with: Profit calculated from Revenue and Costs, with two notes. */
export function sampleDocument(): Document {
  return {
    model: {
      nodes: {
        profit: { id: 'profit', label: 'Profit', kind: 'number', value: null, formula: '=[[revenue]] - [[costs]]' },
        revenue: { id: 'revenue', label: 'Revenue', kind: 'number', value: 3.2e9, unit: 'dollar' },
        costs: { id: 'costs', label: 'Costs', kind: 'number', value: 2.9e9, unit: 'dollar' },
      },
      // Hand-drawn arrows only. Revenue → Profit and Costs → Profit come from Profit's formula.
      edges: {},
    },
    layout: {
      profit: { x: 0, y: 0 },
      revenue: { x: -130, y: 140 },
      costs: { x: 130, y: 140 },
    },
    notes: {
      'note-1': {
        id: 'note-1',
        number: 1,
        title: 'Take rate',
        text: 'Assumes take rate stays flat.\nRevisit after the next earnings call.',
        color: 'yellow',
        expanded: false,
        attachment: { kind: 'node', nodeId: 'revenue', corner: 'top-left' },
        position: { x: -142, y: 128 },
        expandedPosition: { x: -430, y: 90 },
      },
      'note-2': {
        id: 'note-2',
        number: 2,
        title: 'European partnership',
        text: 'Open question: does the European partnership close this year? If it does, it becomes a driver of [[revenue]].',
        color: 'yellow',
        expanded: true,
        attachment: { kind: 'free' },
        position: { x: 330, y: 20 },
        expandedPosition: { x: 400, y: -90 },
      },
    },
    texts: {},
  }
}
