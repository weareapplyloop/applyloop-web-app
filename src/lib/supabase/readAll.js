// PostgREST limits a single response. Callers supply a stable ordering with a unique tie-breaker.
export async function readAll(query) {
  const rows = [];
  for (;;) {
    const { data, error } = await query.range(rows.length, rows.length + 499);
    if (error) throw error;
    rows.push(...data);
    if (data.length < 500) return { data: rows };
  }
}

export async function readProfiles(supabase, ids, fields = 'id, full_name, email') {
  const rows = [];
  for (let i = 0; i < ids.length; i += 100) {
    const { data, error } = await supabase.from('profiles').select(fields).in('id', ids.slice(i, i + 100));
    if (error) throw error;
    rows.push(...data);
  }
  return { data: rows };
}
