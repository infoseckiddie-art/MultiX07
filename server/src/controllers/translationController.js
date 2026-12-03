import env from '../config/env.js';
import { AppError, badRequest } from '../utils/AppError.js';
import { ok } from '../utils/response.js';
import {
  getEffectiveProvider,
  getUsage,
  hasCachedTranslation,
  normalizeLanguageCode,
  recordUsage,
  translate,
  nextQuotaReset,
} from '../services/translationService.js';

function isActivePro(user) {
  if (user.planSlug !== 'pro') return false;
  if (!user.subscriptionExpiresAt) return true;
  return user.subscriptionExpiresAt.getTime() > Date.now();
}

function resolveAccess(user) {
  const provider = getEffectiveProvider();
  const pro = isActivePro(user);
  const planEligible = !env.TRANSLATE_REQUIRE_PRO || pro;
  const mode = provider === 'ai' && planEligible ? 'ai' : 'google';
  return { pro, planEligible, mode };
}

function quotaPayload(used, limit) {
  return {
    used,
    limit,
    remaining: Math.max(0, limit - used),
  };
}

export async function getTranslateStatus(req, res) {
  const access = resolveAccess(req.user);
  const limit = access.pro ? env.TRANSLATE_DAILY_LIMIT_PRO : env.TRANSLATE_DAILY_LIMIT_FREE;
  const usage = await getUsage(req.user._id);

  return ok(res, {
    mode: access.mode,
    modelLabel: access.mode === 'ai' ? env.AI_TRANSLATE_MODEL : 'Google Translate',
    fallbackEnabled: env.TRANSLATE_FALLBACK_GOOGLE,
    quota: {
      ...quotaPayload(usage.count, limit),
      resetsAt: nextQuotaReset().toISOString(),
    },
    planEligible: access.planEligible,
  });
}

export async function translateText(req, res) {
  const { text, targetLang, tone, context } = req.body;

  const normalizedTarget = normalizeLanguageCode(targetLang);
  if (!normalizedTarget) throw badRequest('Unsupported target language');

  const access = resolveAccess(req.user);
  const limit = access.pro ? env.TRANSLATE_DAILY_LIMIT_PRO : env.TRANSLATE_DAILY_LIMIT_FREE;
  const usage = await getUsage(req.user._id);

  let mode = access.mode;

  if (mode === 'ai' && usage.count >= limit) {
    const cached = hasCachedTranslation({
      provider: 'ai',
      tone,
      targetLang: normalizedTarget,
      text,
      context,
    });

    if (!cached) {
      if (!env.TRANSLATE_FALLBACK_GOOGLE) {
        throw new AppError(429, 'DAILY_QUOTA_EXCEEDED', 'Daily translation quota reached', {
          remaining: 0,
          limit,
        });
      }
      mode = 'google';
    }
  }

  const result = await translate({
    text,
    targetLang: normalizedTarget,
    tone,
    context,
    provider: mode,
  });

  const updated = await recordUsage(req.user._id, {
    chars: text.length,
    engine: result.engine,
    cached: result.cached,
  });

  return ok(res, {
    ok: true,
    translatedText: result.translatedText,
    engine: result.engine,
    cached: result.cached,
    quota: quotaPayload(updated.count, limit),
  });
}
