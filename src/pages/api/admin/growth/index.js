import { ApiError, requireAdmin } from '../../../../lib/auth/requireAdmin';

export default async function handler(req, res) {
  if (!['GET', 'POST', 'DELETE'].includes(req.method)) {
    res.setHeader('Allow', 'GET, POST, DELETE');
    return res.status(405).json({ error: 'Method not allowed.' });
  }

  try {
    const { supabase } = await requireAdmin(req);
    const clientId = String(
      (req.method === 'GET' ? req.query.clientId : req.body?.clientId) || ''
    ).trim();

    if (!clientId) {
      throw new ApiError(400, 'clientId is required.');
    }

    if (req.method === 'GET') {
      const [{ data: skillGaps }, { data: certifications }, { data: courses }] =
        await Promise.all([
          supabase
            .from('client_skill_gaps')
            .select('*')
            .eq('client_id', clientId)
            .order('created_at', { ascending: false }),
          supabase
            .from('client_certification_recommendations')
            .select('*')
            .eq('client_id', clientId)
            .order('created_at', { ascending: false }),
          supabase
            .from('client_growth_courses')
            .select('*, growth_courses(*)')
            .eq('client_id', clientId)
            .order('created_at', { ascending: false }),
        ]);

      return res.status(200).json({
        skillGaps: skillGaps || [],
        certifications: certifications || [],
        courses: courses || [],
      });
    }

    if (req.method === 'POST') {
      const { type } = req.body || {};

      if (type === 'skill_gap') {
        const skillName = String(req.body?.skillName || '').trim();
        if (!skillName) throw new ApiError(400, 'Skill name is required.');
        const { data, error } = await supabase
          .from('client_skill_gaps')
          .insert({
            client_id: clientId,
            skill_name: skillName,
            priority: req.body?.priority || 'medium',
            demand_percentage: Number(req.body?.demandPercentage || 70),
            notes: String(req.body?.notes || '').trim() || null,
          })
          .select('*')
          .single();
        if (error) throw new ApiError(500, 'Unable to assign skill gap.');
        return res.status(201).json({ item: data });
      }

      if (type === 'certification') {
        const title = String(req.body?.title || '').trim();
        if (!title) throw new ApiError(400, 'Certification title is required.');
        const { data, error } = await supabase
          .from('client_certification_recommendations')
          .insert({
            client_id: clientId,
            title,
            provider: String(req.body?.provider || 'Industry Recognized').trim(),
            url: String(req.body?.url || '').trim() || null,
            notes: String(req.body?.notes || '').trim() || null,
          })
          .select('*')
          .single();
        if (error) throw new ApiError(500, 'Unable to assign certification.');
        return res.status(201).json({ item: data });
      }

      if (type === 'course') {
        const title = String(req.body?.title || '').trim();
        if (!title) throw new ApiError(400, 'Course title is required.');
        const { data: course, error: courseErr } = await supabase
          .from('growth_courses')
          .insert({
            title,
            provider: String(req.body?.provider || 'Coursera').trim(),
            category: String(req.body?.category || 'Career Growth').trim(),
            level: String(req.body?.level || 'Intermediate').trim(),
            duration: String(req.body?.duration || '4 hours').trim(),
            url: String(req.body?.url || '').trim() || null,
          })
          .select('*')
          .single();

        if (courseErr || !course) throw new ApiError(500, 'Unable to create course.');

        const { data: link, error: linkErr } = await supabase
          .from('client_growth_courses')
          .insert({
            client_id: clientId,
            course_id: course.id,
          })
          .select('*, growth_courses(*)')
          .single();

        if (linkErr) throw new ApiError(500, 'Unable to assign course to client.');
        return res.status(201).json({ item: link });
      }

      throw new ApiError(400, 'type must be skill_gap, certification, or course.');
    }

    const { type, itemId } = req.body || {};
    const tableMap = {
      skill_gap: 'client_skill_gaps',
      certification: 'client_certification_recommendations',
      course: 'client_growth_courses',
    };
    const table = tableMap[type];
    if (!table || !itemId) {
      throw new ApiError(400, 'Valid type and itemId are required.');
    }

    const { error } = await supabase
      .from(table)
      .delete()
      .eq('id', itemId)
      .eq('client_id', clientId);

    if (error) throw new ApiError(500, 'Unable to remove growth item.');
    return res.status(200).json({ deleted: true });
  } catch (error) {
    const statusCode = error instanceof ApiError ? error.statusCode : 500;
    return res.status(statusCode).json({
      error: statusCode >= 500 ? 'Unable to manage client growth items.' : error.message,
    });
  }
}
