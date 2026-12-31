import {
  requirePromptEngineer,
} from '../../../lib/auth/requirePromptEngineer';


export default async function handler(
  req,
  res
) {
  res.setHeader(
    'Cache-Control',
    'no-store'
  );

  if (req.method !== 'GET') {
    res.setHeader(
      'Allow',
      'GET'
    );

    return res.status(405).json({
      error:
        'Method not allowed.',
    });
  }

  try {
    const {
      supabase,
    } =
      await requirePromptEngineer(
        req
      );

    /*
     * Prompt Engineers only need enough
     * Client identity to target an internal
     * Client-specific prompt.
     *
     * Do not expose resumes, onboarding
     * answers, contact details, or other
     * Client data from this endpoint.
     */
    const {
      data: clientRows,
      error: clientsError,
    } = await supabase
      .from('clients')
      .select(`
        id,
        user_id,
        resume_path,
        tailored_resume_path,
        tailored_resume_url,
        tailored_resume_text
      `)
      .order(
        'created_at',
        {
          ascending: false,
        }
      );

    if (clientsError) {
      console.error(
        'Unable to load Prompt Engineer clients:',
        clientsError.code
      );

      return res.status(500).json({
        error:
          'Unable to load Clients.',
      });
    }

    const clients =
      clientRows || [];

    if (clients.length === 0) {
      return res.status(200).json({
        clients: [],
      });
    }

    const userIds = [
      ...new Set(
        clients
          .map(
            (client) =>
              client.user_id
          )
          .filter(Boolean)
      ),
    ];

    let profiles = [];

    if (userIds.length > 0) {
      const {
        data: profileRows,
        error: profilesError,
      } = await supabase
        .from('profiles')
        .select(`
          id,
          full_name
        `)
        .in(
          'id',
          userIds
        );

      if (profilesError) {
        console.error(
          'Unable to load Prompt Engineer Client names:',
          profilesError.code
        );

        return res.status(500).json({
          error:
            'Unable to load Clients.',
        });
      }

      profiles =
        profileRows || [];
    }

    const profileById =
      new Map(
        profiles.map(
          (profile) => [
            profile.id,
            profile,
          ]
        )
      );

    const result =
      clients
        .map(
          (client) => {
            const profile =
              profileById.get(
                client.user_id
              );

            return {
              id:
                client.id,

              fullName:
                String(
                  profile?.full_name ||
                    'Unnamed Client'
                ).trim(),

              hasTailoredResume: Boolean(
                String(client.tailored_resume_text || '').trim() ||
                  client.tailored_resume_path ||
                  client.tailored_resume_url
              ),

              hasOriginalResume: Boolean(client.resume_path),
            };
          }
        )
        .sort(
          (first, second) =>
            first.fullName.localeCompare(
              second.fullName
            )
        );

    return res.status(200).json({
      clients:
        result,
    });

  } catch (error) {
    const statusCode =
      Number.isInteger(
        error?.statusCode
      )
        ? error.statusCode
        : 500;

    if (statusCode >= 500) {
      console.error(
        'Prompt Engineer Clients API error:',
        error?.message ||
          'Unknown error'
      );
    }

    return res
      .status(statusCode)
      .json({
        error:
          statusCode >= 500
            ? 'Unable to load Clients.'
            : error.message,
      });
  }
}
