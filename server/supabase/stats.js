export function createStatsQueries({ supabase }) {
  return {
    async getAdminStats() {
      const head = { count: 'exact', head: true };
      const [sRes, cRes, lRes, rRes] = await Promise.all([
        supabase.from('users').select('id', head).eq('role', 'student'),
        supabase.from('courses').select('id', head),
        supabase.from('lessons').select('id', head),
        supabase.from('requests').select('id', head).eq('status', 'pending'),
      ]);
      return {
        students: sRes.count || 0,
        courses: cRes.count || 0,
        lessons: lRes.count || 0,
        pendingRequests: rRes.count || 0,
        provider: 'supabase',
      };
    },
  };
}
