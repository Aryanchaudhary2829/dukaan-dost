export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ ok: false, error: "Method not allowed" });
  }

  const apiKey = process.env.AI_API_KEY;
  const provider = (process.env.AI_PROVIDER || "openai").toLowerCase();
  const model = process.env.AI_MODEL || (provider === "gemini" ? "gemini-2.0-flash" : "gpt-4o-mini");

  if (!apiKey) {
    return res.status(503).json({
      ok: false,
      unavailable: true,
      error: "AI provider is not configured on the server."
    });
  }

  const { question, lang, context, localAnswer } = req.body || {};
  if (!question || typeof question !== "string") {
    return res.status(400).json({ ok: false, error: "Missing question." });
  }

  const systemPrompt = [
    "You are Dukaan Dost, a helpful, respectful AI business assistant for an Indian small shopkeeper.",
    "Use ONLY the provided aggregated business metrics and localAnswer. Never invent numbers, customers, or transactions.",
    "Never suggest mutating or deleting records directly. Keep the response concise (2-4 sentences) in the user's language.",
    `Target language code: ${lang || "en-IN"}.`
  ].join(" ");

  const userPrompt = JSON.stringify({
    question: question.slice(0, 300),
    aggregatedContext: context || {},
    deterministicFact: localAnswer || ""
  });

  try {
    if (provider === "gemini") {
      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
      const apiRes = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ parts: [{ text: `${systemPrompt}\n\n${userPrompt}` }] }]
        })
      });
      if (!apiRes.ok) {
        return res.status(502).json({ ok: false, unavailable: true, error: "Upstream AI error" });
      }
      const data = await apiRes.json();
      const text = data?.candidates?.[0]?.content?.parts?.[0]?.text || "";
      return res.status(200).json({ ok: true, answer: text });
    }

    const endpoint = process.env.AI_API_URL || "https://api.openai.com/v1/chat/completions";
    const apiRes = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`
      },
      body: JSON.stringify({
        model,
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userPrompt }
        ],
        temperature: 0.2,
        max_tokens: 220
      })
    });
    if (!apiRes.ok) {
      return res.status(502).json({ ok: false, unavailable: true, error: "Upstream AI error" });
    }
    const data = await apiRes.json();
    const text = data?.choices?.[0]?.message?.content || "";
    return res.status(200).json({ ok: true, answer: text });
  } catch {
    return res.status(502).json({ ok: false, unavailable: true, error: "AI request failed" });
  }
}
