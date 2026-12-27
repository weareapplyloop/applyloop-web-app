import {
  requirePromptEngineer,
} from '../../../lib/auth/requirePromptEngineer';

import {
  DEFAULT_TAILORED_RESUME_MODEL_ID,
  listTailoredResumeModels,
} from '../../../lib/ai/supportedModels';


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
    await requirePromptEngineer(
      req
    );

    return res.status(200).json({
      models:
        listTailoredResumeModels(),

      defaultModelId:
        DEFAULT_TAILORED_RESUME_MODEL_ID,
    });
  } catch (error) {
    const statusCode =
      Number.isInteger(
        error?.statusCode
      )
        ? error.statusCode
        : 500;

    if (statusCode === 500) {
      console.error(
        'Prompt Engineer model API error:',
        error?.message ||
          'Unknown error'
      );
    }

    return res
      .status(statusCode)
      .json({
        error:
          statusCode === 500
            ? 'Unable to load supported AI models.'
            : error.message,
      });
  }
}
