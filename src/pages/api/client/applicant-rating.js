import { ApiError } from '../../../lib/auth/requireAdmin';
import { requireClient } from '../../../lib/auth/requireClient';

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export default async function handler(req, res) {
  if (!['GET', 'PUT'].includes(req.method)) {
    res.setHeader('Allow', 'GET, PUT');
    return res.status(405).json({ error: 'Method not allowed.' });
  }

  try {
    const { profile, supabase } = await requireClient(req);

    const { data: client, error: clientError } = await supabase
      .from('clients')
      .select('id, user_id')
      .eq('user_id', profile.id)
      .single();

    if (clientError || !client) {
      throw new ApiError(404, 'Your client record could not be found.');
    }

    const { data: assignments, error: assignmentError } = await supabase
      .from('client_applicant_assignments')
      .select('applicant_id, applicants(id, user_id)')
      .eq('client_id', client.id);

    if (assignmentError) {
      throw new ApiError(500, 'Unable to load your assigned Applicant.');
    }

    const matchedRows = assignments || [];
    const applicantUserIds = [
      ...new Set(matchedRows.map((row) => row.applicants?.user_id).filter(Boolean)),
    ];

    const [{ data: applicantProfiles }, { data: existingRatings }] = await Promise.all([
      applicantUserIds.length > 0
        ? supabase
            .from('profiles')
            .select('id, full_name, role')
            .in('id', applicantUserIds)
        : { data: [] },
      supabase
        .from('applicant_client_ratings')
        .select('id, applicant_id, rating, note, updated_at')
        .eq('client_id', client.id),
    ]);

    const profileMap = new Map((applicantProfiles || []).map((p) => [p.id, p]));
    const ratingMap = new Map((existingRatings || []).map((r) => [r.applicant_id, r]));

    if (req.method === 'GET') {
      const applicants = matchedRows.map((row) => {
        const prof = profileMap.get(row.applicants?.user_id);
        const existing = ratingMap.get(row.applicant_id);
        return {
          applicantId: row.applicant_id,
          applicantUserId: row.applicants?.user_id || null,
          applicantName: prof?.full_name || 'Assigned Applicant',
          rating: existing ? Number(existing.rating) || 0 : 0,
          note: existing?.note || '',
          updatedAt: existing?.updated_at || null,
        };
      });

      return res.status(200).json({ applicants });
    }

    // PUT: save/update overall rating for assigned applicant
    const requestedApplicantId = String(req.body?.applicantId || '').trim();
    const targetRow = requestedApplicantId
      ? matchedRows.find((row) => row.applicant_id === requestedApplicantId)
      : matchedRows[0];

    if (!targetRow) {
      throw new ApiError(403, 'You can only rate an Applicant currently assigned to you.');
    }

    if (requestedApplicantId && !UUID_PATTERN.test(requestedApplicantId)) {
      throw new ApiError(400, 'Invalid applicant ID.');
    }

    const numericRating = Number(req.body?.rating);
    if (!Number.isInteger(numericRating) || numericRating < 1 || numericRating > 5) {
      throw new ApiError(400, 'Select a rating between 1 and 5 stars.');
    }

    const note = String(req.body?.note || '').trim();
    if (note.length > 1000) {
      throw new ApiError(400, 'Feedback note cannot exceed 1,000 characters.');
    }

    const { data: saved, error: upsertError } = await supabase
      .from('applicant_client_ratings')
      .upsert(
        {
          client_id: client.id,
          applicant_id: targetRow.applicant_id,
          rating: numericRating,
          note: note || null,
        },
        { onConflict: 'client_id,applicant_id' }
      )
      .select('id, applicant_id, rating, note, updated_at')
      .single();

    if (upsertError || !saved) {
      throw new ApiError(500, 'Unable to save your rating right now.');
    }

    // Notify the Applicant (best effort)
    try {
      const recipientUserId = targetRow.applicants?.user_id;
      if (recipientUserId) {
        const recipientProf = profileMap.get(recipientUserId);
        const clientName = profile.full_name || 'Your Client';
        const href =
          recipientProf?.role === 'chief_applicant'
            ? '/chief-applicant/performance'
            : '/applicant/performance';
        const messageText = note
          ? `${clientName} rated your work ${numericRating}/5: "${note.slice(0, 140)}${note.length > 140 ? '…' : ''}"`
          : `${clientName} rated your work ${numericRating}/5 stars.`;

        await supabase.from('user_notifications').insert({
          user_id: recipientUserId,
          type: 'feedback',
          title: `New ${numericRating}/5 rating from ${clientName}`,
          message: messageText,
          href,
          metadata: {
            clientId: client.id,
            applicantId: targetRow.applicant_id,
            rating: numericRating,
          },
        });
      }
    } catch (notifErr) {
      console.error('Applicant rating notification error:', notifErr);
    }

    const targetProf = profileMap.get(targetRow.applicants?.user_id);

    return res.status(200).json({
      rating: {
        applicantId: saved.applicant_id,
        applicantName: targetProf?.full_name || 'Assigned Applicant',
        value: Number(saved.rating),
        note: saved.note || '',
        updatedAt: saved.updated_at,
      },
    });
  } catch (error) {
    const statusCode = error instanceof ApiError ? error.statusCode : 500;
    if (statusCode >= 500) {
      console.error('Client applicant rating API error:', error);
    }
    return res.status(statusCode).json({
      error: statusCode >= 500 ? 'Unable to save your rating right now.' : error.message,
    });
  }
}
