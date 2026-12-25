import { describe, expect, it } from 'vitest'
import { spokenMask, spokenText } from '../shared/speech'
import { renderInlineMarkdown } from '../shared/text'

const text = 'Here it is. ![The island](https://ts1.mm.bing.net/th?id=a_b_c&pid=15.1)'

describe('pictures in a reply', () => {
  it('are shown, with the address left as it is', () => {
    expect(renderInlineMarkdown(text)).toBe(
      'Here it is. <img src="https://ts1.mm.bing.net/th?id=a_b_c&amp;pid=15.1" alt="The island" loading="lazy" referrerpolicy="no-referrer">',
    )
  })

  it('are never read aloud', () => {
    expect(spokenText(text, spokenMask(text), { start: 0, end: text.length })).toBe('Here it is.')
  })

  it('take no word marks', () => {
    const marks = [...text.matchAll(/\S+/g)].map((m) => ({ start: m.index, end: m.index + m[0].length, className: 'w' }))
    const html = renderInlineMarkdown(text, marks)
    expect(html).toContain('alt="The island"')
    expect(html.match(/class="w"/g)).toHaveLength(3)
  })

  it('are held back while they are still arriving', () => {
    expect(renderInlineMarkdown('Here. ![The isl')).toBe('Here. ')
    expect(renderInlineMarkdown('Here. ![The island](https://ts1.mm')).toBe('Here. ')
  })

  it('load over https only', () => {
    expect(renderInlineMarkdown('![x](javascript:alert(1))')).not.toContain('<img')
    expect(renderInlineMarkdown('![x](http://a.example/b.png)')).not.toContain('<img')
  })
})
