// Supabase returns at most 1000 rows per request; page through to get everything.
// build: () => a fresh query (so .range() can be applied each time). Must have a stable order.
export async function fetchAll(build, pageSize = 1000, max = 50000) {
  const rows = []
  for (let from = 0; from < max; from += pageSize) {
    const { data, error } = await build().range(from, from + pageSize - 1)
    if (error) throw error
    rows.push(...data)
    if (data.length < pageSize) break
  }
  return rows
}
