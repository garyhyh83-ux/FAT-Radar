import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'

const TEXT = '#C7CED9'
const RED = '#FF3B5C'
const AMBER = '#FFB800'
const ORANGE = '#FF6B35'
const HIGHLIGHT = '#FFD27A'

function nodeText(node: any): string {
  if (!node) return ''
  if (node.type === 'text') return node.value || ''
  return (node.children || []).map(nodeText).join('')
}

function headingColor(text: string) {
  if (/情绪|大局|昨日复盘|定调/.test(text)) return RED
  if (/风险/.test(text)) return ORANGE
  return AMBER
}

const components: any = {
  h1: ({ children }: any) => (
    <div className="text-[15px] font-bold text-amber border-b border-[#4A6488] pb-2 mb-2 leading-snug">
      {children}
    </div>
  ),
  h2: ({ children, node }: any) => {
    const color = headingColor(nodeText(node))
    return (
      <div className="flex items-center gap-2 mt-3 mb-1.5">
        <span className="w-[3px] h-3.5 rounded-sm shrink-0" style={{ background: color }} />
        <span className="text-[13px] font-bold leading-snug" style={{ color }}>{children}</span>
      </div>
    )
  },
  strong: ({ children }: any) => (
    <strong className="font-bold" style={{ color: HIGHLIGHT }}>{children}</strong>
  ),
  em: ({ children }: any) => (
    <em className="italic" style={{ color: '#8A94A6' }}>{children}</em>
  ),
  p: ({ children }: any) => (
    <p className="text-[12px] leading-relaxed my-1" style={{ color: TEXT }}>{children}</p>
  ),
  ul: ({ children }: any) => <ul className="list-disc pl-4 my-1 space-y-0.5">{children}</ul>,
  ol: ({ children }: any) => <ol className="list-decimal pl-4 my-1 space-y-0.5">{children}</ol>,
  li: ({ children }: any) => (
    <li className="text-[12px] leading-relaxed" style={{ color: TEXT }}>{children}</li>
  ),
  blockquote: ({ children }: any) => (
    <blockquote className="border-l-2 border-amber bg-amber/5 px-2.5 py-1.5 my-2 rounded-r text-[11px] leading-relaxed" style={{ color: TEXT }}>
      {children}
    </blockquote>
  ),
  table: ({ children }: any) => (
    <div className="overflow-x-auto my-2">
      <table className="w-full text-[11px] border-collapse">{children}</table>
    </div>
  ),
  thead: ({ children }: any) => <thead className="bg-[#161B26]">{children}</thead>,
  th: ({ children }: any) => (
    <th className="border border-[#4A6488] px-2 py-1 text-left font-bold text-[#E5E7EB]">{children}</th>
  ),
  td: ({ children }: any) => (
    <td className="border border-[#4A6488] px-2 py-1 align-top" style={{ color: TEXT }}>{children}</td>
  ),
  hr: () => <hr className="border-[#2A2F3A] my-2" />,
}

export default function MarkdownContent({ content }: { content: string }) {
  return (
    <ReactMarkdown remarkPlugins={[remarkGfm]} components={components}>
      {content}
    </ReactMarkdown>
  )
}
