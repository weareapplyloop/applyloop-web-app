import { ApiError } from '../../../lib/auth/requireAdmin';
import { requireClient } from '../../../lib/auth/requireClient';
import {
  CLIENT_ONBOARDING_MAX_TOTAL,
  CLIENT_TARGET_MARKETS,
  getOnboardingQuestionsForAnswers,
} from '../../../shared/config/clientOnboardingQuestions';

const FORM_FIELDS = `
  id,
  user_id,
  answers,
  current_question,
  status,
  started_at,
  last_saved_at,
  submitted_at,
  created_at,
  updated_at
`;

function validateAnswers(value) {
  if (
    value === undefined ||
    value === null
  ) {
    return undefined;
  }

  if (
    typeof value !== 'object' ||
    Array.isArray(value)
  ) {
    throw new ApiError(
      400,
      'Onboarding answers must be valid form data.'
    );
  }

  if (value.targetMarkets !== undefined) {
    if (!Array.isArray(value.targetMarkets)) {
      throw new ApiError(
        400,
        'Target markets must be a list.'
      );
    }

    const targetMarkets = [
      ...new Set(
        value.targetMarkets
          .map((market) =>
            String(market || '').trim()
          )
          .filter(Boolean)
      ),
    ];

    const invalidMarket =
      targetMarkets.find(
        (market) =>
          !CLIENT_TARGET_MARKETS.includes(
            market
          )
      );

    if (invalidMarket) {
      throw new ApiError(
        400,
        'One or more selected target markets are invalid.'
      );
    }

    value.targetMarkets =
      targetMarkets;
  }

  if (value.targetRoles !== undefined) {
    const roles = String(
      value.targetRoles || ''
    )
      .split(/[\n,]/)
      .map((role) => role.trim())
      .filter(Boolean);

    if (roles.length > 10) {
      throw new ApiError(
        400,
        'You can add a maximum of 10 target roles.'
      );
    }
  }

  if (
    value.specialization !== undefined &&
    String(value.specialization).trim()
      .length > 200
  ) {
    throw new ApiError(
      400,
      'Specialization must be 200 characters or fewer.'
    );
  }

  return value;
}

function validateQuestion(value) {
  if (value === undefined) {
    return undefined;
  }

  const question = Number(value);

  if (
    !Number.isInteger(question) ||
    question < 1 ||
    question > CLIENT_ONBOARDING_MAX_TOTAL
  ) {
    throw new ApiError(
      400,
      `The current question must be between 1 and ${CLIENT_ONBOARDING_MAX_TOTAL}.`
    );
  }

  return question;
}

function formatForm(form) {
  return {
    id: form.id,
    answers: form.answers || {},
    currentQuestion: form.current_question,
    status: form.status,
    startedAt: form.started_at,
    lastSavedAt: form.last_saved_at,
    submittedAt: form.submitted_at,
    createdAt: form.created_at,
    updatedAt: form.updated_at,
  };
}

async function ensureClientRecord(
  supabase,
  profileId
) {
  const {
    data: client,
    error,
  } = await supabase
    .from('clients')
    .select('id, resume_path')
    .eq('user_id', profileId)
    .maybeSingle();

  if (error) {
    console.error(
      'Unable to verify client record:',
      error
    );

    throw new ApiError(
      500,
      'Your client record could not be verified.'
    );
  }

  if (!client) {
    throw new ApiError(
      404,
      'Your client record could not be found.'
    );
  }

  return client;
}

async function getOrCreateForm(
  supabase,
  profileId
) {
  const {
    data: existingForm,
    error: readError,
  } = await supabase
    .from('client_onboarding_forms')
    .select(FORM_FIELDS)
    .eq('user_id', profileId)
    .maybeSingle();

  if (readError) {
    console.error(
      'Unable to load onboarding form:',
      readError
    );

    throw new ApiError(
      500,
      'Your onboarding form could not be loaded.'
    );
  }

  if (existingForm) {
    return existingForm;
  }

  const {
    data: createdForm,
    error: createError,
  } = await supabase
    .from('client_onboarding_forms')
    .insert({
      user_id: profileId,
    })
    .select(FORM_FIELDS)
    .single();

  if (createError || !createdForm) {
    if (createError?.code === '23505') {
      const {
        data: form,
        error: retryError,
      } = await supabase
        .from('client_onboarding_forms')
        .select(FORM_FIELDS)
        .eq('user_id', profileId)
        .single();

      if (!retryError && form) {
        return form;
      }
    }

    console.error(
      'Unable to create onboarding form:',
      createError
    );

    throw new ApiError(
      500,
      'Your onboarding form could not be created.'
    );
  }

  return createdForm;
}

export default async function handler(req, res) {
  if (
    !['GET', 'PATCH', 'POST'].includes(
      req.method
    )
  ) {
    res.setHeader(
      'Allow',
      'GET, PATCH, POST'
    );

    return res.status(405).json({
      error: 'Method not allowed.',
    });
  }

  try {
    const {
      profile,
      supabase,
    } = await requireClient(req);

    const client = await ensureClientRecord(
      supabase,
      profile.id
    );

    const form = await getOrCreateForm(
      supabase,
      profile.id
    );

    if (req.method === 'GET') {
      return res.status(200).json({
        onboarding: formatForm(form),
      });
    }

    const answers = validateAnswers(
      req.body?.answers
    );

    if (req.method === 'PATCH') {
      const currentQuestion =
        validateQuestion(
          req.body?.currentQuestion
        );

      if (
        answers === undefined &&
        currentQuestion === undefined
      ) {
        throw new ApiError(
          400,
          'There is no onboarding progress to save.'
        );
      }

      if (form.status === 'submitted') {
        throw new ApiError(
          409,
          'Your onboarding form has already been submitted.'
        );
      }

      const now = new Date().toISOString();

      const changes = {
        status: 'in_progress',
        started_at:
          form.started_at || now,
        last_saved_at: now,
      };

      if (answers !== undefined) {
        changes.answers = {
          ...(form.answers || {}),
          ...answers,
        };
      }

      if (currentQuestion !== undefined) {
        changes.current_question =
          currentQuestion;
      }

      const {
        data: updatedForm,
        error: updateError,
      } = await supabase
        .from('client_onboarding_forms')
        .update(changes)
        .eq('id', form.id)
        .select(FORM_FIELDS)
        .single();

      if (updateError || !updatedForm) {
        console.error(
          'Unable to save onboarding progress:',
          updateError
        );

        throw new ApiError(
          500,
          'Your onboarding progress could not be saved.'
        );
      }

      return res.status(200).json({
        message:
          'Onboarding progress saved.',
        onboarding:
          formatForm(updatedForm),
      });
    }

    if (form.status === 'submitted') {
      return res.status(200).json({
        message:
          'Your onboarding form has already been submitted.',
        onboarding: formatForm(form),
      });
    }

    const now = new Date().toISOString();

    const finalAnswers =
      answers === undefined
        ? form.answers || {}
        : {
            ...(form.answers || {}),
            ...answers,
          };

    if (!client.resume_path) {
      throw new ApiError(
        400,
        'Upload your resume before submitting onboarding.'
      );
    }

    const fullName = String(
      finalAnswers.fullName || ''
    ).trim();

    const phone = String(
      finalAnswers.phone || ''
    ).trim();

    const currentLocation = String(
      finalAnswers.currentLocation || ''
    ).trim();

    if (!fullName) {
      throw new ApiError(
        400,
        'Your full name is required.'
      );
    }

    if (!phone) {
      throw new ApiError(
        400,
        'Your phone number is required.'
      );
    }

    if (!currentLocation) {
      throw new ApiError(
        400,
        'Your current location is required.'
      );
    }

    const {
      error: profileSyncError,
    } = await supabase
      .from('profiles')
      .update({
        full_name: fullName,
        phone,
        ...(finalAnswers.primaryCountry
          ? { country: String(finalAnswers.primaryCountry).trim() }
          : {}),
      })
      .eq('id', profile.id);

    if (profileSyncError) {
      console.error(
        'Unable to synchronize onboarding profile:',
        profileSyncError
      );

      throw new ApiError(
        500,
        'Your profile information could not be updated.'
      );
    }

    const clientChanges = {
      address: currentLocation,
    };

    if (
      Object.prototype.hasOwnProperty.call(
        finalAnswers,
        'linkedinUrl'
      )
    ) {
      clientChanges.linkedin_url =
        String(
          finalAnswers.linkedinUrl || ''
        ).trim();
    }

    if (
      Object.prototype.hasOwnProperty.call(
        finalAnswers,
        'portfolioUrl'
      )
    ) {
      clientChanges.portfolio_url =
        String(
          finalAnswers.portfolioUrl || ''
        ).trim();
    }

    const {
      error: clientSyncError,
    } = await supabase
      .from('clients')
      .update(clientChanges)
      .eq('id', client.id);

    if (clientSyncError) {
      console.error(
        'Unable to synchronize onboarding client:',
        clientSyncError
      );

      throw new ApiError(
        500,
        'Your client information could not be updated.'
      );
    }

    const finalQuestions = getOnboardingQuestionsForAnswers(finalAnswers);

    const {
      data: submittedForm,
      error: submitError,
    } = await supabase
      .from('client_onboarding_forms')
      .update({
        answers: finalAnswers,
        current_question: finalQuestions.length,
        status: 'submitted',
        started_at:
          form.started_at || now,
        last_saved_at: now,
        submitted_at: now,
      })
      .eq('id', form.id)
      .select(FORM_FIELDS)
      .single();

    if (submitError || !submittedForm) {
      console.error(
        'Unable to submit onboarding form:',
        submitError
      );

      throw new ApiError(
        500,
        'Your onboarding form could not be submitted.'
      );
    }

    return res.status(200).json({
      message:
        'Onboarding submitted successfully.',
      onboarding:
        formatForm(submittedForm),
    });
  } catch (error) {
    const statusCode =
      error instanceof ApiError
        ? error.statusCode
        : 500;

    if (statusCode >= 500) {
      console.error(
        'Client onboarding API error:',
        error
      );
    }

    return res.status(statusCode).json({
      error:
        statusCode >= 500
          ? 'Unable to process your onboarding right now.'
          : error.message,
    });
  }
}
