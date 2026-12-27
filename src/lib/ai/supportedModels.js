/*
 * ApplyLoop supported AI models.
 *
 * Prompt Engineers select MODEL identity only.
 *
 * Provider routing stays server-side and must not
 * be exposed as part of the Prompt Engineer choice.
 */

export const DEFAULT_TAILORED_RESUME_MODEL_ID =
  'openai/gpt-oss-120b';


const TAILORED_RESUME_MODELS =
  Object.freeze([
    {
      id:
        'openai/gpt-oss-120b',

      label:
        'GPT-OSS 120B',

      /*
       * Internal Hugging Face routing.
       * This is intentionally not returned to
       * the Prompt Engineer UI.
       */
      requestModel:
        'openai/gpt-oss-120b:cerebras',
    },

    {
      id:
        'openai/gpt-oss-20b',

      label:
        'GPT-OSS 20B',

      /*
       * Internal routing only.
       */
      requestModel:
        'openai/gpt-oss-20b:groq',
    },
  ]);


export function listTailoredResumeModels() {
  return TAILORED_RESUME_MODELS.map(
    (model) => ({
      id:
        model.id,

      label:
        model.label,
    })
  );
}


export function isSupportedTailoredResumeModel(
  modelId
) {
  const normalized =
    String(modelId || '')
      .trim();

  return TAILORED_RESUME_MODELS.some(
    (model) =>
      model.id === normalized
  );
}


export function resolveTailoredResumeModel(
  modelId
) {
  const normalized =
    String(
      modelId ||
        DEFAULT_TAILORED_RESUME_MODEL_ID
    ).trim();

  const model =
    TAILORED_RESUME_MODELS.find(
      (candidate) =>
        candidate.id === normalized
    );

  if (!model) {
    const error =
      new Error(
        'The selected AI model is not supported.'
      );

    error.statusCode = 400;

    throw error;
  }

  return model;
}
