import React, { useState, useMemo, useEffect, useCallback } from "react";

const ENGINES = [
  { id: "chatgpt", label: "ChatGPT", color: "#57C99A" },
  { id: "perplexity", label: "Perplexity", color: "#5B8DEF" },
  { id: "gemini", label: "Gemini", color: "#B27BE6" },
  { id: "aio", label: "AI Overviews", color: "#E8A13C" },
];

const SENTIMENTS = [
  { id: "none", label: "—", color: "#8A97B4" },
  { id: "positive", label: "Favourable", color: "#57C99A" },
  { id: "neutral", label: "Neutral", color: "#8A97B4" },
  { id: "negative", label: "Unfavourable", color: "#E0668A" },
  { id: "inaccurate", label: "Inaccurate", color: "#E8A13C" },
];

const DEFAULT_PROJECT = {
  category: "AI content marketing & GEO platforms",
  brands: [
    { name: "Pepper", domain: "pepper.inc", own: true },
    { name: "Contently", domain: "contently.com", own: false },
    { name: "Jasper", domain: "jasper.ai", own: false },
    { name: "MarketMuse", domain: "marketmuse.com", own: false },
    { name: "Writesonic", domain: "writesonic.com", own: false },
  ],
  prompts: [
    { id: "p1", text: "What are the best AI content marketing platforms?", stage: "Awareness" },
    { id: "p2", text: "Best tools for generative engine optimization (GEO)", stage: "Consideration" },
    { id: "p3", text: "Contently vs Pepper vs Jasper for enterprise content", stage: "Comparison" },
    { id: "p4", text: "Which tool tracks my brand's visibility in ChatGPT and Perplexity?", stage: "Comparison" },
    { id: "p5", text: "Affordable alternatives to Contently for content marketing", stage: "Decision" },
  ],
  responses: {},
};

const STORAGE_KEY = "geo-lab-project-v2";

// ---------- analysis helpers ----------
function escapeRx(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
function mentioned(text, brand) {
  if (!text) return false;
  const rx = new RegExp(`\\b${escapeRx(brand.name)}\\b`, "i");
  return rx.test(text);
}
function cited(text, brand) {
  if (!text || !brand.domain) return false;
  return text.toLowerCase().includes(brand.domain.toLowerCase());
}
function firstIndex(text, brand) {
  if (!text) return Infinity;
  const i = text.toLowerCase().indexOf(brand.name.toLowerCase());
  return i === -1 ? Infinity : i;
}

export default function App() {
  const [project, setProject] = useState(DEFAULT_PROJECT);
  const [activePrompt, setActivePrompt] = useState("p1");
  const [tab, setTab] = useState("collect"); // collect | scorecard
  const [loaded, setLoaded] = useState(false);
  const [insight, setInsight] = useState("");
  const [insightLoading, setInsightLoading] = useState(false);
  const [insightError, setInsightError] = useState("");
  const [copied, setCopied] = useState(false);
  
  // API settings
  const [apiStatus, setApiStatus] = useState({
    openai: false,
    gemini: false,
    perplexity: false,
    anthropic: false,
  });

  // Fetch API keys status from backend
  useEffect(() => {
    fetch("/api/status")
      .then((res) => res.json())
      .then((data) => setApiStatus(data))
      .catch((err) => console.error("Could not fetch API keys status:", err));
  }, []);

  // load persisted project
  useEffect(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        setProject(JSON.parse(saved));
      }
    } catch (e) {
      console.warn("Storage read failed, using defaults");
    } finally {
      setLoaded(true);
    }
  }, []);

  // persist on change
  useEffect(() => {
    if (!loaded) return;
    const t = setTimeout(() => {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(project));
      } catch (e) {
        console.warn("Storage write failed");
      }
    }, 400);
    return () => clearTimeout(t);
  }, [project, loaded]);

  const setResponse = useCallback((pid, eid, text) => {
    setProject((p) => {
      const responses = { ...p.responses };
      const forPrompt = { ...(responses[pid] || {}) };
      forPrompt[eid] = { ...(forPrompt[eid] || {}), text };
      responses[pid] = forPrompt;
      return { ...p, responses };
    });
  }, []);

  const setSentiment = useCallback((pid, eid, brandName, sid) => {
    setProject((p) => {
      const responses = { ...p.responses };
      const forPrompt = { ...(responses[pid] || {}) };
      const cell = { ...(forPrompt[eid] || { text: "" }) };
      const sent = { ...(cell.sentiment || {}) };
      sent[brandName] = sid;
      cell.sentiment = sent;
      forPrompt[eid] = cell;
      responses[pid] = forPrompt;
      return { ...p, responses };
    });
  }, []);

  // ---------- compute scorecard ----------
  const analysis = useMemo(() => {
    const cells = []; // every filled (prompt,engine) pair
    project.prompts.forEach((pr) => {
      ENGINES.forEach((en) => {
        const cell = project.responses?.[pr.id]?.[en.id];
        if (cell && cell.text && cell.text.trim().length > 0) {
          cells.push({ promptId: pr.id, engineId: en.id, text: cell.text, sentiment: cell.sentiment || {} });
        }
      });
    });
    const filled = cells.length;

    const perBrand = project.brands.map((b) => {
      let mentions = 0, citations = 0, prominenceSum = 0, prominenceN = 0;
      const byEngine = {};
      ENGINES.forEach((e) => (byEngine[e.id] = { filled: 0, mentions: 0, citations: 0 }));
      const sentimentTally = {};
      cells.forEach((c) => {
        byEngine[c.engineId].filled += 1;
        const m = mentioned(c.text, b);
        const ci = cited(c.text, b);
        if (m) {
          mentions += 1;
          byEngine[c.engineId].mentions += 1;
          // prominence: rank of this brand's first index among all mentioned brands in the cell
          const idxs = project.brands
            .map((bb) => ({ name: bb.name, i: firstIndex(c.text, bb) }))
            .filter((x) => x.i !== Infinity)
            .sort((a, z) => a.i - z.i);
          const rank = idxs.findIndex((x) => x.name === b.name);
          if (rank >= 0) {
            prominenceSum += rank + 1;
            prominenceN += 1;
          }
        }
        if (ci) {
          citations += 1;
          byEngine[c.engineId].citations += 1;
        }
        const sid = c.sentiment[b.name];
        if (sid && sid !== "none") sentimentTally[sid] = (sentimentTally[sid] || 0) + 1;
      });
      return {
        ...b,
        mentions,
        citations,
        sov: filled ? mentions / filled : 0,
        citationRate: filled ? citations / filled : 0,
        avgProminence: prominenceN ? prominenceSum / prominenceN : null,
        byEngine,
        sentimentTally,
      };
    });

    // gaps: prompts/engines where own brand absent but a competitor present
    const own = project.brands.find((b) => b.own);
    const gaps = [];
    if (own) {
      cells.forEach((c) => {
        const ownM = mentioned(c.text, own);
        if (!ownM) {
          const compsPresent = project.brands.filter((b) => !b.own && mentioned(c.text, b)).map((b) => b.name);
          if (compsPresent.length) {
            const pr = project.prompts.find((p) => p.id === c.promptId);
            const en = ENGINES.find((e) => e.id === c.engineId);
            gaps.push({ prompt: pr?.text || c.promptId, engine: en?.label || c.engineId, comps: compsPresent });
          }
        }
      });
    }

    const maxSov = Math.max(0.0001, ...perBrand.map((b) => b.sov));
    return { filled, perBrand, gaps, own, maxSov };
  }, [project]);

  const totalCells = project.prompts.length * ENGINES.length;

  // ---------- AI insight via Express Backend Proxy ----------
  async function generateInsight() {
    setInsightLoading(true);
    setInsightError("");
    setInsight("");
    const own = analysis.own?.name || "the brand";
    const summary = analysis.perBrand
      .map(
        (b) =>
          `${b.name}${b.own ? " (own)" : ""}: appears in ${Math.round(b.sov * 100)}% of answers, cited in ${Math.round(
            b.citationRate * 100
          )}%, avg prominence ${b.avgProminence ? b.avgProminence.toFixed(1) : "n/a"}`
      )
      .join("; ");
    const gapText = analysis.gaps
      .slice(0, 8)
      .map((g) => `On ${g.engine} for "${g.prompt}", ${own} is absent while ${g.comps.join(", ")} appear`)
      .join(". ");
    const prompt = `You are an AI-search (GEO) strategist. Based only on this measured data, write a tight gap analysis for ${own} in the category "${project.category}". Be specific and actionable. Three short paragraphs max, plain prose, no bullet points, no preamble.
DATA: ${summary}.
GAPS: ${gapText || "none recorded yet"}.`;
    
    try {
      const res = await fetch("/api/insight", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt }),
      });
      if (!res.ok) {
        throw new Error("Server returned an error generating insights");
      }
      const data = await res.json();
      if (data.text) {
        setInsight(data.text);
      } else {
        setInsightError("No insight came back. Try again, or read the scorecard directly.");
      }
    } catch (e) {
      setInsightError("Couldn't reach the analysis service. The scorecard below still works without it.");
    } finally {
      setInsightLoading(false);
    }
  }

  function copySummary() {
    const own = analysis.own?.name || "Brand";
    const lines = [];
    lines.push(`GEO VISIBILITY SCORECARD — ${project.category}`);
    lines.push(`Answers analysed: ${analysis.filled} of ${totalCells} prompt x engine cells`);
    lines.push("");
    lines.push("SHARE OF VOICE (mention rate) / CITATION RATE:");
    analysis.perBrand
      .slice()
      .sort((a, b) => b.sov - a.sov)
      .forEach((b) => {
        lines.push(
          `  ${b.name}${b.own ? " *" : ""}: ${Math.round(b.sov * 100)}% mentioned, ${Math.round(
            b.citationRate * 100
          )}% cited${b.avgProminence ? `, avg rank ${b.avgProminence.toFixed(1)}` : ""}`
        );
      });
    if (analysis.gaps.length) {
      lines.push("");
      lines.push(`GAPS where ${own} is invisible but competitors appear:`);
      analysis.gaps.slice(0, 12).forEach((g) => lines.push(`  ${g.engine} — "${g.prompt}" → ${g.comps.join(", ")}`));
    }
    navigator.clipboard?.writeText(lines.join("\n"));
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  }

  function resetProject() {
    if (!confirm("Clear all pasted answers and start fresh? Your brand and prompt setup are kept.")) return;
    setProject((p) => ({ ...p, responses: {} }));
    setInsight("");
  }

  // ---------- setup editors ----------
  function addBrand() {
    setProject((p) => ({ ...p, brands: [...p.brands, { name: "New brand", domain: "", own: false }] }));
  }
  function editBrand(i, field, val) {
    setProject((p) => {
      const brands = p.brands.map((b, idx) => (idx === i ? { ...b, [field]: val } : b));
      if (field === "own" && val) brands.forEach((b, idx) => (b.own = idx === i));
      return { ...p, brands };
    });
  }
  function removeBrand(i) {
    setProject((p) => ({ ...p, brands: p.brands.filter((_, idx) => idx !== i) }));
  }
  function addPrompt() {
    const id = "p" + Date.now();
    setProject((p) => ({ ...p, prompts: [...p.prompts, { id, text: "New prompt", stage: "Custom" }] }));
    setActivePrompt(id);
  }
  function editPrompt(id, field, val) {
    setProject((p) => ({ ...p, prompts: p.prompts.map((pr) => (pr.id === id ? { ...pr, [field]: val } : pr)) }));
  }
  function removePrompt(id) {
    setProject((p) => {
      const prompts = p.prompts.filter((pr) => pr.id !== id);
      const responses = { ...p.responses };
      delete responses[id];
      return { ...p, prompts, responses };
    });
    if (activePrompt === id && project.prompts.length > 1) setActivePrompt(project.prompts[0].id);
  }

  const activePromptObj = project.prompts.find((p) => p.id === activePrompt);

  if (!loaded) {
    return (
      <div className="geo-root">
        <div className="geo-wrap"><p className="muted">Loading your project…</p></div>
      </div>
    );
  }

  // Count active API keys
  const activeKeysCount = Object.values(apiStatus).filter(Boolean).length;

  return (
    <div className="geo-root">
      <div className="geo-wrap">
        <div className="top-bar">
          <div className="eyebrow">Generative Engine Optimization · field instrument</div>
          <div className="api-badge-container">
            <span className="api-badge-label">API Connections:</span>
            {ENGINES.map((e) => {
              // Gemini acts as fallback/driver for AIO as well
              const apiKeyId = e.id === "aio" ? "gemini" : e.id;
              const hasKey = apiStatus[apiKeyId];
              return (
                <span 
                  key={e.id} 
                  className={`api-badge ${hasKey ? "connected" : "demo"}`}
                  title={hasKey ? `${e.label} API Connected` : `${e.label} API in Demo/Simulation Mode`}
                >
                  <span className="dot" style={{ background: e.color }} />
                  {e.label} {hasKey ? "Live" : "Demo"}
                </span>
              );
            })}
          </div>
        </div>

        <h1 className="geo-title">GEO Visibility Lab</h1>
        <p className="lede">
          Analyze buyer-intent queries across four AI search engines. You can paste actual search result text manually, or run them automatically in demo mode/with API credentials.
        </p>

        {activeKeysCount === 0 && (
          <div className="banner-info">
            <span className="banner-icon">💡</span>
            <div className="banner-body">
              <strong>Running in Demo Mode:</strong> No API keys detected in your `.env` file. You can still auto-generate simulated answers for any prompt instantly to test the dashboard, or paste real answers from your browser. Configure keys in <code>.env</code> for live engine connectivity.
            </div>
          </div>
        )}

        <div className="steps">
          <div className="step">
            <div className="n">01</div>
            <div className="t">Configure Field</div>
            <div className="d">Define category, tracked brand, competitors, and query prompts.</div>
          </div>
          <div className="step">
            <div className="n">02</div>
            <div className="t">Populate Responses</div>
            <div className="d">Use manual copy-paste from engines, or run one-click simulated/API queries.</div>
          </div>
          <div className="step">
            <div className="n">03</div>
            <div className="t">Analyze Scorecard</div>
            <div className="d">Review share of voice, citation depth, averages, and auto-generated gap analysis.</div>
          </div>
        </div>

        <div className="tabs">
          <button className={`tab ${tab === "collect" ? "active" : ""}`} onClick={() => setTab("collect")}>Set up & collect</button>
          <button className={`tab ${tab === "scorecard" ? "active" : ""}`} onClick={() => setTab("scorecard")}>Scorecard</button>
        </div>

        {tab === "collect" && (
          <>
            <div className="panel animate-fade">
              <h2>The field</h2>
              <div className="field" style={{ marginBottom: 16 }}>
                <label className="lbl">Category / Question Space</label>
                <input className="txt" value={project.category} onChange={(e) => setProject((p) => ({ ...p, category: e.target.value }))} />
              </div>
              <label className="lbl" style={{ display: "block", marginBottom: 8 }}>Brands Tracked (Mark your own brand with Star)</label>
              <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                {project.brands.map((b, i) => (
                  <div className="brandgrid" key={i}>
                    <input className="txt" value={b.name} onChange={(e) => editBrand(i, "name", e.target.value)} placeholder="Brand name" />
                    <input className="txt" value={b.domain} onChange={(e) => editBrand(i, "domain", e.target.value)} placeholder="domain.com (for domain citation)" />
                    <button className={`btn ${b.own ? "btn-own-active" : "ghost"}`} onClick={() => editBrand(i, "own", true)}>
                      {b.own ? "★ Your Brand" : "Set as Mine"}
                    </button>
                    <button className="btn ghost danger" onClick={() => removeBrand(i)} aria-label="Remove brand">Remove</button>
                  </div>
                ))}
              </div>
              <button className="btn primary-accent" style={{ marginTop: 12 }} onClick={addBrand}>+ Add brand</button>
            </div>

            <div className="collect-cols">
              <div className="panel animate-fade">
                <h2>Prompts</h2>
                <div className="promptlist">
                  {project.prompts.map((pr) => {
                    const filledCount = ENGINES.filter((e) => project.responses?.[pr.id]?.[e.id]?.text?.trim()).length;
                    return (
                      <button key={pr.id} className={`prompt-item ${activePrompt === pr.id ? "active" : ""}`} onClick={() => setActivePrompt(pr.id)}>
                        <div style={{ flex: 1 }}>
                          <div className="stage">{pr.stage} · {filledCount}/4 engines</div>
                          <div className="prompt-text-display">{pr.text}</div>
                        </div>
                      </button>
                    );
                  })}
                </div>
                <button className="btn primary-accent" style={{ marginTop: 12 }} onClick={addPrompt}>+ Add prompt</button>
              </div>

              <div className="panel animate-fade">
                <h2>Collect answers</h2>
                {activePromptObj && (
                  <>
                    <div className="row" style={{ marginBottom: 12 }}>
                      <input className="txt" style={{ flex: 1 }} value={activePromptObj.text} onChange={(e) => editPrompt(activePromptObj.id, "text", e.target.value)} />
                      <select className="txt" style={{ width: 140 }} value={activePromptObj.stage} onChange={(e) => editPrompt(activePromptObj.id, "stage", e.target.value)}>
                        {["Awareness", "Consideration", "Comparison", "Decision", "Custom"].map((s) => <option key={s}>{s}</option>)}
                      </select>
                      <button className="btn ghost danger" onClick={() => removePrompt(activePromptObj.id)}>Delete</button>
                    </div>
                    <EngineCollector
                      promptObj={activePromptObj}
                      project={project}
                      setResponse={setResponse}
                      setSentiment={setSentiment}
                      apiStatus={apiStatus}
                    />
                  </>
                )}
              </div>
            </div>
          </>
        )}

        {tab === "scorecard" && (
          <>
            <div className="toolbar animate-fade">
              <button className="btn" onClick={copySummary}>Copy Summary</button>
              <button className="btn primary" onClick={generateInsight} disabled={insightLoading || analysis.filled === 0}>
                {insightLoading ? "Analyzing scorecard…" : "Generate AI gap analysis"}
              </button>
              <button className="btn ghost danger" onClick={resetProject}>Clear answers</button>
            </div>

            {analysis.filled === 0 ? (
              <div className="panel animate-fade">
                <div className="empty">
                  No engine responses found. Set up prompts, select an engine, and click <strong>Auto-query</strong> or paste response copy. Results will aggregate here.
                </div>
              </div>
            ) : (
              <>
                <div className="panel animate-fade">
                  <h2>Share of Voice (SOV) — appearance across {analysis.filled} responses</h2>
                  <div className="lead">
                    {analysis.perBrand.slice().sort((a, b) => b.sov - a.sov).map((b) => (
                      <div className="barrow" key={b.name}>
                        <div className="bname">
                          {b.name}
                          {b.own && <span className="pill own-tag">yours</span>}
                        </div>
                        <div className="track">
                          <div 
                            className="fill" 
                            style={{ 
                              width: `${Math.max(3, b.sov * 100)}%`, 
                              background: b.own ? "var(--beacon)" : "var(--signal)",
                              boxShadow: b.own ? "0 0 10px rgba(242,184,75,0.3)" : "0 0 10px rgba(91,208,196,0.2)"
                            }} 
                          />
                        </div>
                        <div className="pct">{Math.round(b.sov * 100)}%</div>
                      </div>
                    ))}
                  </div>
                  <div className="legend">
                    <span><span className="dot" style={{ background: "var(--beacon)" }} /> Your brand</span>
                    <span><span className="dot" style={{ background: "var(--signal)" }} /> Competitors</span>
                    <span className="muted">SOV = percent of total responses containing the brand name.</span>
                  </div>
                </div>

                <div className="grid-scorecards">
                  <div className="panel animate-fade" style={{ flex: 1 }}>
                    <h2>Citations & Rank Position</h2>
                    <table className="matrix">
                      <thead>
                        <tr>
                          <th className="brandcol">Brand</th>
                          <th>SOV</th>
                          <th>Cited rate</th>
                          <th>Avg priority rank</th>
                        </tr>
                      </thead>
                      <tbody>
                        {analysis.perBrand.slice().sort((a, b) => b.citationRate - a.citationRate).map((b) => (
                          <tr key={b.name}>
                            <td className="brandcol">{b.name}{b.own && " ★"}</td>
                            <td className="mono">{Math.round(b.sov * 100)}%</td>
                            <td className="mono" style={{ color: b.citationRate > 0 ? "var(--beacon)" : "var(--muted)" }}>
                              {Math.round(b.citationRate * 100)}%
                            </td>
                            <td className="mono">{b.avgProminence ? `#${b.avgProminence.toFixed(1)}` : "—"}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    <div className="legend">
                      <span className="muted">Rank #1 is the first brand mentioned. Citing is verified when the brand domain is found.</span>
                    </div>
                  </div>

                  <div className="panel animate-fade" style={{ flex: 1 }}>
                    <h2>Engine Matrices</h2>
                    <div style={{ overflowX: "auto" }}>
                      <table className="matrix">
                        <thead>
                          <tr>
                            <th className="brandcol">Brand</th>
                            {ENGINES.map((e) => <th key={e.id}><span style={{ color: e.color }}>{e.label}</span></th>)}
                          </tr>
                        </thead>
                        <tbody>
                          {analysis.perBrand.map((b) => (
                            <tr key={b.name}>
                              <td className="brandcol">{b.name}{b.own && " ★"}</td>
                              {ENGINES.map((e) => {
                                const cellData = b.byEngine[e.id];
                                const state = cellData.filled === 0 ? "n/a" : cellData.citations > 0 ? "cited" : cellData.mentions > 0 ? "mention" : "absent";
                                const style = {
                                  cited: { background: e.color, color: "#0F1422", fontWeight: 700 },
                                  mention: { background: "transparent", border: `1.5px solid ${e.color}`, color: e.color },
                                  absent: { background: "var(--ink)", color: "var(--muted)", border: "1px solid var(--line)" },
                                  "n/a": { background: "transparent", color: "var(--line)" },
                                }[state];
                                const glyph = { cited: "●", mention: "○", absent: "·", "n/a": "" }[state];
                                return <td key={e.id}><span className="cellstate" style={style}>{glyph}</span></td>;
                              })}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    <div className="legend" style={{ marginTop: 16 }}>
                      <span><span className="cellstate" style={{ background: "var(--beacon)", color: "#0F1422", width: 16, height: 16 }}>●</span> cited</span>
                      <span><span className="cellstate" style={{ border: "1.5px solid var(--beacon)", color: "var(--beacon)", width: 16, height: 16 }}>○</span> mentioned</span>
                      <span><span className="cellstate" style={{ border: "1px solid var(--line)", color: "var(--muted)", width: 16, height: 16 }}>·</span> absent</span>
                    </div>
                  </div>
                </div>

                {analysis.gaps.length > 0 && (
                  <div className="panel animate-fade">
                    <h2>Coverage Gaps — rivals mentioned where you are absent</h2>
                    <div className="gaps-list">
                      {analysis.gaps.slice(0, 12).map((g, i) => (
                        <div className="gapitem" key={i}>
                          <span className="gap-alert-tag">GAP</span>
                          On <strong>{g.engine}</strong> for “{g.prompt}”, you are invisible while <b>{g.comps.join(", ")}</b> appear.
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {(insight || insightError) && (
                  <div className="panel animate-fade">
                    <h2>AI gap analysis</h2>
                    {insightError ? (
                      <p className="error-text">{insightError}</p>
                    ) : (
                      <div className="insight-card">
                        <div className="insight">{insight}</div>
                      </div>
                    )}
                  </div>
                )}
              </>
            )}
          </>
        )}

        <footer className="footer">
          This laboratory benchmarks directionally. Generative models fluctuate on geo-locations, custom contexts, and random seeds. Treat benchmarks as structural indicators.
        </footer>
      </div>

      {copied && <div className="toast">Summary copied to clipboard</div>}
    </div>
  );
}

function EngineCollector({ promptObj, project, setResponse, setSentiment, apiStatus }) {
  const [active, setActive] = useState(ENGINES[0].id);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const cell = project.responses?.[promptObj.id]?.[active] || { text: "", sentiment: {} };
  const text = cell.text || "";
  
  const detected = project.brands.map((b) => {
    const rx = new RegExp(`\\b${b.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i");
    const m = text && rx.test(text);
    const c = text && b.domain && text.toLowerCase().includes(b.domain.toLowerCase());
    return { name: b.name, own: b.own, m, c };
  });

  const queryEngine = async () => {
    setLoading(true);
    setError("");
    try {
      const res = await fetch("/api/query", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prompt: promptObj.text,
          engineId: active,
          brands: project.brands,
        }),
      });

      if (!res.ok) {
        const errData = await res.json();
        throw new Error(errData.error || "Failed to query the selected engine");
      }

      const data = await res.json();
      setResponse(promptObj.id, active, data.text);
    } catch (err) {
      console.error(err);
      setError(err.message || "Request timed out or endpoint failed");
    } finally {
      setLoading(false);
    }
  };

  const apiKeyId = active === "aio" ? "gemini" : active;
  const isKeyActive = apiStatus[apiKeyId];

  return (
    <div className="collector-wrap">
      <div className="engine-tab">
        {ENGINES.map((e) => {
          const has = project.responses?.[promptObj.id]?.[e.id]?.text?.trim();
          return (
            <button 
              key={e.id} 
              className={`et ${active === e.id ? "active" : ""}`} 
              style={active === e.id ? { color: e.color, borderColor: e.color } : {}} 
              onClick={() => {
                setActive(e.id);
                setError("");
              }}
            >
              <span className="dot" style={{ background: e.color }} />
              {e.label}
              {has && <span className="check">✓</span>}
            </button>
          );
        })}
      </div>

      <div className="query-banner-actions">
        <span className="query-banner-text">
          {isKeyActive ? (
            <span>🚀 Live connection loaded. Query API directly.</span>
          ) : (
            <span>⚡ Simulated output. Runs instant mockup with brand detection.</span>
          )}
        </span>
        <button 
          className="btn btn-auto-run" 
          onClick={queryEngine} 
          disabled={loading}
          style={{ borderColor: ENGINES.find((e) => e.id === active)?.color }}
        >
          {loading ? "Fetching..." : `Auto-Query ${ENGINES.find((e) => e.id === active)?.label}`}
        </button>
      </div>

      {error && <div className="error-banner">{error}</div>}

      <textarea
        className="txt area-collect"
        placeholder={`Paste the response copy or let Auto-Query run above...`}
        value={text}
        onChange={(e) => setResponse(promptObj.id, active, e.target.value)}
      />

      {text.trim() && (
        <>
          <div className="detected">
            <h4 style={{ margin: "0 0 6px 0", fontSize: "12px", color: "var(--muted)" }}>Detected Brands</h4>
            <div className="detected-chips">
              {detected.map((d) => (
                <span 
                  className="det" 
                  key={d.name} 
                  style={{ 
                    borderColor: d.c ? "var(--beacon)" : d.m ? "var(--signal)" : "var(--line)", 
                    color: d.c ? "var(--beacon)" : d.m ? "var(--signal)" : "var(--muted)",
                    background: d.m ? "rgba(91,208,196,0.05)" : "transparent"
                  }}
                >
                  {d.c ? "● cited" : d.m ? "○ mentioned" : "· absent"} {d.name}{d.own ? " ★" : ""}
                </span>
              ))}
            </div>
          </div>
          
          <div className="sentiment-block">
            <div className="lbl" style={{ marginBottom: 8 }}>
              Tone representation override (optional, adjusts representation weight)
            </div>
            {detected.filter((d) => d.m).map((d) => (
              <div className="sent-row" key={d.name}>
                <span className="sent-brand-name">{d.name}</span>
                <div className="sent-options">
                  {SENTIMENTS.filter((s) => s.id !== "none").map((s) => {
                    const sel = (cell.sentiment || {})[d.name] === s.id;
                    return (
                      <button 
                        key={s.id} 
                        className="sent-chip" 
                        onClick={() => setSentiment(promptObj.id, active, d.name, sel ? "none" : s.id)}
                        style={sel ? { borderColor: s.color, color: s.color, background: "rgba(255,255,255,0.02)" } : {}}
                      >
                        {s.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
