// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { downloadBlob } from './download'

describe('downloadBlob', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    document.body.innerHTML = ''
  })

  it('creates an object URL, triggers anchor click while attached, and cleans up', () => {
    const blob = new Blob(['test content'], { type: 'text/plain' })
    const createObjectURL = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:mock-url')
    const revokeObjectURL = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})

    let clickedHref = ''
    let clickedDownload = ''
    let attachedWhenClicked = false
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      clickedHref = this.href
      clickedDownload = this.download
      attachedWhenClicked = this.isConnected
    })

    downloadBlob(blob, 'sample.ses')

    expect(createObjectURL).toHaveBeenCalledWith(blob)
    expect(clickSpy).toHaveBeenCalledTimes(1)
    expect(clickedHref).toBe('blob:mock-url')
    expect(clickedDownload).toBe('sample.ses')
    expect(attachedWhenClicked).toBe(true)
    expect(document.body.querySelector('a')).toBeNull()
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:mock-url')
  })

  it('still removes anchor and revokes object URL if click throws', () => {
    const blob = new Blob(['test content'], { type: 'text/plain' })
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:error-url')
    const revokeObjectURL = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {
      throw new Error('click failed')
    })

    expect(() => downloadBlob(blob, 'broken.docx')).toThrow('click failed')
    expect(document.body.querySelector('a')).toBeNull()
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:error-url')
  })
})
