import { describe, expect, it } from 'vitest'
import { negotiate, parseAccept, type Representation } from '../../worker/http/negotiate'

const ALL: Representation[] = ['html', 'markdown', 'json']

describe('parseAccept', () => {
  it('parses media ranges, q-values and ignores other params', () => {
    expect(parseAccept('text/html;level=1;q=0.5, application/json')).toEqual([
      { type: 'text', subtype: 'html', q: 0.5 },
      { type: 'application', subtype: 'json', q: 1 },
    ])
  })

  it('clamps q into [0,1] and drops invalid ranges', () => {
    expect(parseAccept('text/html;q=7, nonsense, */json, text/plain;q=-1')).toEqual([
      { type: 'text', subtype: 'html', q: 1 },
      { type: 'text', subtype: 'plain', q: 0 },
    ])
  })
})

describe('negotiate', () => {
  it('defaults to HTML without a preference', () => {
    expect(negotiate(undefined, ALL)).toBe('html')
    expect(negotiate('', ALL)).toBe('html')
    expect(negotiate('*/*', ALL)).toBe('html')
  })

  it('selects exact media types', () => {
    expect(negotiate('text/markdown', ALL)).toBe('markdown')
    expect(negotiate('application/json', ALL)).toBe('json')
    expect(negotiate('text/html', ALL)).toBe('html')
  })

  it('honours quality values', () => {
    expect(negotiate('text/markdown;q=0.5, application/json', ALL)).toBe('json')
    expect(negotiate('text/html;q=0.1, text/markdown;q=0.9', ALL)).toBe('markdown')
  })

  it('handles wildcards with specificity', () => {
    // text/* matches html and markdown equally → server preference (html)
    expect(negotiate('text/*', ALL)).toBe('html')
    // explicit markdown beats */* at equal q
    expect(negotiate('text/markdown, */*', ALL)).toBe('markdown')
    // a browser-style header picks HTML
    expect(negotiate('text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8', ALL)).toBe('html')
    expect(negotiate('application/*', ALL)).toBe('json')
  })

  it('respects explicitly unacceptable types (q=0) even under a wildcard', () => {
    expect(negotiate('*/*, text/html;q=0', ALL)).toBe('markdown')
    expect(negotiate('*/*, text/html;q=0, text/markdown;q=0', ALL)).toBe('json')
    expect(negotiate('text/*;q=0, */*', ALL)).toBe('json')
  })

  it('returns null when nothing is acceptable (→ 406)', () => {
    expect(negotiate('image/png', ALL)).toBeNull()
    expect(negotiate('text/markdown', ['html'])).toBeNull()
    expect(negotiate('*/*;q=0', ALL)).toBeNull()
  })

  it('treats an unparseable header as absent', () => {
    expect(negotiate('garbage', ALL)).toBe('html')
  })
})
