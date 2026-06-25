import express from "express";
import cors from "cors";
import "dotenv/config";

const app = express();
const port = process.env.PORT || 5000;

app.use(cors());
app.use(express.json());

// API Status endpoint to report which keys are loaded
app.get("/api/status", (req, res) => {
  res.json({
    openai: !!process.env.OPENAI_API_KEY,
    gemini: !!process.env.GEMINI_API_KEY,
    perplexity: !!process.env.PERPLEXITY_API_KEY,
    anthropic: !!process.env.ANTHROPIC_API_KEY,
  });
});

// Endpoint to query an AI engine
app.post("/api/query", async (req, res) => {
  const { prompt, engineId, brands } = req.body;

  if (!prompt || !engineId) {
    return res.status(400).json({ error: "Missing prompt or engineId" });
  }

  // Get active key based on engine
  let apiKey = "";
  if (engineId === "chatgpt") apiKey = process.env.OPENAI_API_KEY;
  if (engineId === "gemini") apiKey = process.env.GEMINI_API_KEY;
  if (engineId === "perplexity") apiKey = process.env.PERPLEXITY_API_KEY;
  if (engineId === "aio") apiKey = process.env.GEMINI_API_KEY; // Use Gemini as fallback for Google AIO

  // If no API key is provided, return a mock response with brand citations for demo purposes
  if (!apiKey) {
    const mockResponse = generateMockResponse(engineId, prompt, brands || []);
    return res.json({
      text: mockResponse,
      isMock: true,
      message: `No API key found for ${engineId}. Returned simulated response for demo.`,
    });
  }

  try {
    let resultText = "";

    if (engineId === "chatgpt") {
      const response = await fetch("https://api.openai.com/v1/chat/completions", {
        method: "POST",
        headers: {
          "Authorization": `Bearer ${apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model: "gpt-4o-mini",
          messages: [{ role: "user", content: prompt }],
          temperature: 0.7,
        }),
      });

      if (!response.ok) {
        const err = await response.json();
        throw new Error(err.error?.message || "OpenAI API returned an error");
      }
      const data = await response.json();
      resultText = data.choices?.[0]?.message?.content || "";

    } else if (engineId === "perplexity") {
      const response = await fetch("https://api.perplexity.ai/chat/completions", {
        method: "POST",
        headers: {
          "Authorization": `Bearer ${apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model: "sonar",
          messages: [{ role: "user", content: prompt }],
        }),
      });

      if (!response.ok) {
        const errText = await response.text();
        throw new Error(`Perplexity API error: ${errText}`);
      }
      const data = await response.json();
      resultText = data.choices?.[0]?.message?.content || "";

    } else if (engineId === "gemini" || engineId === "aio") {
      // For Gemini, query the v1beta API
      // If engine is AI Overviews, simulate search grounding by prepending instructions or using key features
      const geminiPrompt = engineId === "aio" 
        ? `${prompt}\n\n(Provide standard search results and sources matching the query in a synthesized overview format, listing domains of top sites.)`
        : prompt;

      const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${apiKey}`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          contents: [{
            parts: [{ text: geminiPrompt }]
          }]
        }),
      });

      if (!response.ok) {
        const err = await response.json();
        throw new Error(err.error?.message || "Gemini API returned an error");
      }
      const data = await response.json();
      resultText = data.candidates?.[0]?.content?.parts?.[0]?.text || "";
    }

    res.json({ text: resultText, isMock: false });
  } catch (error) {
    console.error(`Error querying ${engineId}:`, error);
    res.status(500).json({ error: error.message || "Failed to query the AI engine" });
  }
});

// Endpoint to generate Claude insights
app.post("/api/insight", async (req, res) => {
  const { prompt } = req.body;
  const apiKey = process.env.ANTHROPIC_API_KEY;

  if (!prompt) {
    return res.status(400).json({ error: "Missing prompt payload" });
  }

  if (!apiKey) {
    // Return a mock gap analysis if no Anthropic key
    const mockInsight = `Based on the measured Share of Voice, Contently and Jasper lead visibility in the AI content marketing space. Pepper shows moderate presence but has critical gaps on Perplexity and ChatGPT for enterprise-level search intents. 

To improve visibility, Pepper should secure authoritative editorial mentions and build landing pages targeting high-intent prompts where Contently currently dominates. Adding domain citation backlinks in industry forums will help address Perplexity's citation algorithm.

Specifically, optimization should focus on Comparison and Decision-stage search triggers, where competitors are frequently cited but Pepper is entirely absent.`;
    return res.json({
      text: mockInsight,
      isMock: true,
      message: "No Anthropic API key found. Returned simulated gap analysis for demo.",
    });
  }

  try {
    const response = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "x-api-key": apiKey,
        "anthropic-version": "2023-06-01",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: "claude-3-5-sonnet-20241022",
        max_tokens: 1000,
        messages: [{ role: "user", content: prompt }],
      }),
    });

    if (!response.ok) {
      const err = await response.json();
      throw new Error(err.error?.message || "Anthropic API returned an error");
    }
    const data = await response.json();
    const resultText = data.content?.filter(item => item.type === "text").map(item => item.text).join("\n").trim() || "";
    res.json({ text: resultText, isMock: false });
  } catch (error) {
    console.error("Error generating insight:", error);
    res.status(500).json({ error: error.message || "Failed to generate gap analysis" });
  }
});

// Serve frontend in production (optional, client-side is fine in dev)
app.use(express.static("dist"));

app.listen(port, () => {
  console.log(`[GEO Lab Backend] Server listening at http://localhost:${port}`);
});

// Helper to generate custom, context-aware mock responses
function generateMockResponse(engineId, prompt, brands) {
  const engineLabels = {
    chatgpt: "ChatGPT",
    perplexity: "Perplexity",
    gemini: "Gemini",
    aio: "Google AI Overviews",
  };
  const engineLabel = engineLabels[engineId] || engineId;

  if (brands.length === 0) {
    return `This is a simulated response from ${engineLabel} for the prompt: "${prompt}". Please add brands in the configuration panel to see automated brand detection.`;
  }

  // Pick random subset of brands to mention or cite
  const shuffled = [...brands].sort(() => 0.5 - Math.random());
  
  // Decide which brands appear
  // We want to make sure the "own" brand is sometimes missing to create gaps, and competitors appear
  const ownBrand = brands.find(b => b.own);
  const mentionOwn = Math.random() > 0.45; // 55% chance to mention own brand
  
  const selectedBrands = shuffled.filter(b => {
    if (b.own) return mentionOwn;
    return Math.random() > 0.3; // 70% chance to mention a competitor
  }).slice(0, 3); // max 3 brands

  if (selectedBrands.length === 0) {
    // Ensure at least one competitor is mentioned
    const competitor = brands.find(b => !b.own);
    if (competitor) selectedBrands.push(competitor);
  }

  // Construct text
  let responseText = `Here is an analysis from ${engineLabel} regarding the prompt: "${prompt}".\n\n`;
  responseText += `For standard workflows in this domain, several options are widely recommended:\n\n`;

  selectedBrands.forEach((b, index) => {
    const isCited = Math.random() > 0.4 && b.domain; // 60% chance to include citation domain
    if (index === 0) {
      responseText += `1. **${b.name}** is recognized as a leader. ${isCited ? `For details, check out their main site at ${b.domain}.` : "It offers excellent enterprise features and workflow management."}\n`;
    } else if (index === 1) {
      responseText += `2. **${b.name}** provides strong competition in this space. ${isCited ? `Learn more at ${b.domain}.` : "It is popular for mid-market teams looking for quick implementation."}\n`;
    } else {
      responseText += `3. **${b.name}** offers a budget-friendly option. ${isCited ? `Their official page is ${b.domain}.` : "Good support options make it ideal for startups."}\n`;
    }
  });

  responseText += `\nDepending on your exact requirements, we suggest exploring these options and matching them to your team's budget and scaling needs.`;
  return responseText;
}
