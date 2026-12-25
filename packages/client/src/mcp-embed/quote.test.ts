// @vitest-environment happy-dom
import { expect, it } from 'vitest'
import { Editor } from '@tiptap/core'
import { createEditorExtensions } from '@/extensions/editorExtensions'
import { selectionQuote } from './quote'

const doc = { id: 17, uid: 'uid', revision: 7, title: '文档' }
const paragraph = (nodeId: string, text: string) => ({ type:'stdParagraph', attrs:{nodeId}, content:[{type:'text',text}] })
it('uses the nearest stored ID, clause label and 32 Unicode characters to disambiguate repeated text', () => {
  const prefix = '😀'.repeat(33)
  const content = { type:'doc',content:[{type:'chapter',attrs:{nodeId:'ch',secType:'scope'},content:[
    {type:'chapterTitle',content:[{type:'text',text:'范围'}]},
    paragraph('p1', '应当' + prefix + '应当' + '字'.repeat(34)),paragraph('p2','另外'),
  ]}]}
  const ed = new Editor({ extensions:createEditorExtensions(),content })
  try {
    let from = 0, to = 0
    ed.state.doc.descendants((node,pos) => {
      if (node.isText && node.text?.includes(prefix)) from = pos+2+prefix.length
      if (node.text === '另外') to = pos+2
    })
    ed.commands.setTextSelection({from,to:from+2})
    expect(selectionQuote(ed.state.selection,{...doc,content})).toMatchObject({
      mode:'located',anchor:{nodeId:'p1'},clauseLabel:'1',prefix:'😀'.repeat(32),suffix:'字'.repeat(32),selectedText:'应当',
    })
    ed.commands.setTextSelection({from,to})
    expect(selectionQuote(ed.state.selection,{...doc,content})).toMatchObject({mode:'reference-only'})
    ed.commands.setTextSelection(1)
    expect(selectionQuote(ed.state.selection,{...doc,content})).toBeNull()
  } finally { ed.destroy() }
})
