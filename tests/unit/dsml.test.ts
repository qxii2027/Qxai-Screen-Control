import { describe, expect, it } from 'vitest'
import { DsmlFilter, parseDsmlCalls, stripDsml } from '../../src/main/agent/dsml'

const SAMPLE = `<｜｜DSML｜｜ calls>
<｜｜DSML｜｜ invoke name="agent_click">
<｜｜DSML｜｜ parameter name="x" string="false">0.4</｜｜DSML｜｜ parameter>
<｜｜DSML｜｜ parameter name="y" string="false">0.902</｜｜DSML｜｜ parameter>
</｜｜DSML｜｜ invoke>
</｜｜DSML｜｜ calls>`

describe('DSML tool markup', () => {
  it('parses DeepSeek-style invoke blocks', () => {
    const calls = parseDsmlCalls(SAMPLE)
    expect(calls).toEqual([
      { name: 'agent_click', arguments: { x: 0.4, y: 0.902 } }
    ])
  })

  it('parses multiple invokes and preserves string parameters', () => {
    const block = `<||DSML|| calls>
<||DSML|| invoke name="agent_type">
<||DSML|| parameter name="text" string="true">你好 &amp; 再见</||DSML|| parameter>
</||DSML|| invoke>
<||DSML|| invoke name="agent_wait">
<||DSML|| parameter name="ms" string="false">500</||DSML|| parameter>
</||DSML|| invoke>
</||DSML|| calls>`
    const calls = parseDsmlCalls(block)
    expect(calls).toHaveLength(2)
    expect(calls[0]).toEqual({
      name: 'agent_type',
      arguments: { text: '你好 & 再见' }
    })
    expect(calls[1]).toEqual({ name: 'agent_wait', arguments: { ms: 500 } })
  })

  it('strips markup from complete text', () => {
    expect(stripDsml(`你好！\n${SAMPLE}\n完成`)).toBe('你好！\n\n完成')
  })

  it('hides markup split across stream chunks', () => {
    const filter = new DsmlFilter()
    const input = `先看一下。\n${SAMPLE}\n好的。`
    let visible = ''
    for (let index = 0; index < input.length; index += 7) {
      visible += filter.push(input.slice(index, index + 7))
    }
    visible += filter.flush()
    expect(visible).toBe('先看一下。\n\n好的。')
    expect(filter.takeCalls()).toEqual([
      { name: 'agent_click', arguments: { x: 0.4, y: 0.902 } }
    ])
  })

  it('does not emit a partial marker at the end of a stream', () => {
    const filter = new DsmlFilter()
    const prefix = '普通文本 '.repeat(10)
    const visible = filter.push(`${prefix}<｜｜DS`)
    expect(visible).not.toContain('<｜｜DS')
    expect(visible + filter.flush()).toBe(`${prefix}<｜｜DS`)
  })

  it('drops an unterminated markup block', () => {
    expect(stripDsml(`回答\n<｜｜DSML｜｜ calls>\n<｜｜DSML｜｜ invoke name="x">`)).toBe(
      '回答\n'
    )
    const filter = new DsmlFilter()
    const visible = filter.push(`回答\n<｜｜DSML｜｜ calls>\n<｜｜DSML｜｜ invoke name="x">`)
    expect(visible).toBe('回答\n')
    expect(filter.flush()).toBe('')
  })
})
