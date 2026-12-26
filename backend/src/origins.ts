export function allowedOrigins() {
  const configured = process.env.CORS_ORIGINS?.split(",").map((origin) => origin.trim()).filter(Boolean);
  return new Set(configured?.length ? configured : ["http://localhost:5173"]);
}

export function originAllowed(origin: string | undefined) {
  return !origin || allowedOrigins().has(origin);
}
