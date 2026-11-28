import { useState } from 'react'
import {
  useReactTable, getCoreRowModel, getSortedRowModel, flexRender,
  type ColumnDef, type SortingState,
} from '@tanstack/react-table'
import FlashRow from './FlashRow'

export default function PoolTable<T extends { thscode: string }>({
  columns, data, rowClassName,
}: { columns: ColumnDef<T, any>[]; data: T[]; rowClassName?: (row: T) => string }) {
  const [sorting, setSorting] = useState<SortingState>([])
  const table = useReactTable({
    columns, data, state: { sorting }, onSortingChange: setSorting,
    getCoreRowModel: getCoreRowModel(), getSortedRowModel: getSortedRowModel(),
  })

  return (
    <table className="w-full text-xs">
      <thead>
        {table.getHeaderGroups().map((hg) => (
          <tr key={hg.id}>
            {hg.headers.map((h) => (
              <th key={h.id} onClick={h.column.getToggleSortingHandler()}
                className="sticky top-0 z-10 bg-panel px-2 py-1.5 text-left text-[#9CA3AF] border-b border-panel cursor-pointer select-none font-medium">
                {flexRender(h.column.columnDef.header, h.getContext())}
                {{ asc: ' ↑', desc: ' ↓' }[h.column.getIsSorted() as string] ?? ''}
              </th>
            ))}
          </tr>
        ))}
      </thead>
      <tbody>
        {table.getRowModel().rows.length === 0 ? (
          <tr>
            <td colSpan={columns.length} className="px-2 py-6 text-center text-gray text-sm">暂无数据</td>
          </tr>
        ) : (
          table.getRowModel().rows.map((row) => (
            <FlashRow key={row.original.thscode} code={row.original.thscode} name={(row.original as any)?.name}
              className={rowClassName?.(row.original)}>
              {row.getVisibleCells().map((cell) => (
                <td key={cell.id} className="px-2 py-1 border-t border-panel">
                  {flexRender(cell.column.columnDef.cell, cell.getContext())}
                </td>
              ))}
            </FlashRow>
          ))
        )}
      </tbody>
    </table>
  )
}
