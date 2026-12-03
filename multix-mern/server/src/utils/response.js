export function ok(res, data, meta) {
  return res.json({ success: true, data, ...(meta ? { meta } : {}) });
}

export function created(res, data, meta) {
  return res.status(201).json({ success: true, data, ...(meta ? { meta } : {}) });
}

export function noContent(res) {
  return res.status(204).end();
}

export function paginated(res, items, { page, limit, total }) {
  return ok(res, items, {
    page,
    limit,
    total,
    pages: Math.max(1, Math.ceil(total / limit)),
  });
}
