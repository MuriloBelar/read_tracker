// Articles collected in the Claude research conversation on agentic session classification.
// Imported once, on first install, as topic SEED_TOPIC in stage 'later'.
export const SEED_TOPIC = "Agentic session classification (from Claude)";
export const SEED_ARTICLES = [
 {
  "title": "Agentic coding and persistent returns to expertise",
  "url": "https://www.anthropic.com/research/claude-code-expertise",
  "summary": "Anthropic (Hitzig et al.) (2026) · Theme: Session classification · Priority: High. Classifies: Whole session (transcript). Offers: 9 work modes; decision attribution; expertise; occupation; success classifiers. Takeaway: One label per session; validated vs telemetry (>90% code-modifying sessions had code changes); prompts in appendix. Claude checked: Read (appendix not opened)."
 },
 {
  "title": "The Shift to Agentic AI: Evidence from Codex",
  "url": "https://arxiv.org/abs/2606.26959",
  "summary": "OpenAI (Johnston et al.) (2026) · Theme: Token spend by work type · Priority: High. Classifies: Single request; persona per user (30-day majority). Offers: Two-level task taxonomy; token shares by task, job title, seniority; power-user measures. Takeaway: Best precedent for token spend by work type; prompts in Appendices D–E. Claude checked: Read."
 },
 {
  "title": "SWE-chat: Coding Agent Interactions From Real Users in the Wild",
  "url": "https://arxiv.org/abs/2604.20779",
  "summary": "Stanford (Baumann et al.) (2026) · Theme: Session classification · Priority: High. Classifies: Session (persona, success) + prompt (intent). Offers: Public dataset of ~18K coding-agent sessions; full prompts and human validation (App. F). Takeaway: Prompt-only intent leaves 31.5% 'other'; persona from full timeline; cost per committed line by coding mode. Claude checked: Read."
 },
 {
  "title": "Re-Reading Is Not Free: Token Traces and Cache-Aware Energy Estimation",
  "url": "https://arxiv.org/abs/2611.20873",
  "summary": "Vartziotis et al. (2026) · Theme: Token spend by work type · Priority: High. Classifies: Task episodes within sessions. Offers: Splits sessions into episodes, keyword task type, tokens by task type; 4 token classes; subagent reconstruction. Takeaway: Task label explains 6.3% of token variance vs 88.9% for turns/session position/model; cache reads 94.8%; subagents undercounted ~10x. Claude checked: Read."
 },
 {
  "title": "Coding-Agent Benchmarks Should Match Their Users' Task Flows",
  "url": "https://arxiv.org/abs/2610.09633",
  "summary": "JetBrains Research (Slinko et al.) (2026) · Theme: Session classification · Priority: High. Classifies: Single user message. Offers: 16-intent taxonomy (App. A); task transitions within sessions; TFAS metric. Takeaway: Only validation is inter-model agreement 76.1%; taxonomy origin = internal JetBrains categorization. Claude checked: Read."
 },
 {
  "title": "Programming by Chat: 11,579 Real-World AI-Assisted IDE Sessions",
  "url": "https://arxiv.org/abs/2604.00436",
  "summary": "Tang, Li et al. (ASE) (2026) · Theme: Session classification · Priority: High. Classifies: Message (multi-label) + session archetypes. Offers: 7 categories / 20 subcategories codebook; sequence clustering into 6 archetypes. Takeaway: Macro-F1 0.80 vs 400-message reference; human κ 0.67; weak clusters (silhouette 0.07). Claude checked: Third-party summary."
 },
 {
  "title": "How Coding Agents Fail Their Users",
  "url": "https://arxiv.org/abs/2605.29442",
  "summary": "Tang et al. (Notre Dame) (2026) · Theme: Validation / method · Priority: Medium. Classifies: Whole session → episodes. Offers: Whole-session extraction + evidence filter; head-tail truncation; abductive codebook. Takeaway: Precision 0.93; label accuracy 0.82; misalignment persists across sessions. Claude checked: Read."
 },
 {
  "title": "Harvesting SWE Benchmarks from Wild Vibe Coding Sessions (SessionFarmer)",
  "url": "https://arxiv.org/abs/2611.02440",
  "summary": "ByteDance (Lu et al.) (2026) · Theme: Segmentation · Priority: Medium. Classifies: Work episodes across sessions. Offers: Groups sessions+commits into goal-centred episodes; LLM relevance filter. Takeaway: 87.6% of tasks need requirements added later; ~14% span multiple sessions. Claude checked: Read."
 },
 {
  "title": "Measuring AI agent autonomy in practice",
  "url": "https://www.anthropic.com/research/measuring-agent-autonomy",
  "summary": "Anthropic (McCain et al.) (2026) · Theme: Power users / autonomy · Priority: Medium. Classifies: Sessions & turns. Offers: Auto-approval, interruptions, turn duration; links Claude Code workflows. Takeaway: Auto-approve 20%→40% with experience; API sessions can't be linked. Claude checked: Search summary."
 },
 {
  "title": "AI Agents and Higher-Order Work",
  "url": "https://papers.ssrn.com/sol3/papers.cfm?abstract_id=5713646",
  "summary": "Suproteem Sarkar (Chicago Booth) (2026) · Theme: Power users / autonomy · Priority: Medium. Classifies: Conversation-starting request (unconfirmed). Offers: Implementation vs higher-order work (delegation, context, planning) on Cursor. Takeaway: Experienced devs delegate differently; classification method not confirmed. Claude checked: Search summary."
 },
 {
  "title": "Economic Index: AI's impact on software development",
  "url": "https://www.anthropic.com/research/impact-software-development",
  "summary": "Anthropic (2025) · Theme: Autonomy · Priority: Medium. Classifies: Conversation. Offers: Automation vs augmentation on Claude Code vs Claude.ai. Takeaway: 79% automation on Claude Code vs 49% chat. Claude checked: Search summary."
 },
 {
  "title": "Introducing the Anthropic Economic Index",
  "url": "https://www.anthropic.com/research/the-anthropic-economic-index",
  "summary": "Anthropic (2025) · Theme: Usage taxonomies (general) · Priority: Low. Classifies: Conversation. Offers: O*NET task mapping; Directive/Feedback Loop/Learning/Task Iteration/Validation. Takeaway: Foundation of automation vs augmentation framing. Claude checked: Search summary."
 },
 {
  "title": "Economic Index report: Cadences",
  "url": "https://www.anthropic.com/research/economic-index-june-2026-report",
  "summary": "Anthropic (2026) · Theme: Usage taxonomies (general) · Priority: Low. Classifies: Conversation / session. Offers: Methods adapted for long agentic tasks. Takeaway: Chat transcripts no longer capture agentic use well. Claude checked: Search summary."
 },
 {
  "title": "How People Use ChatGPT",
  "url": "https://www.nber.org/papers/w34255",
  "summary": "OpenAI / NBER (Chatterji et al.) (2025) · Theme: Usage taxonomies (general) · Priority: Medium. Classifies: Message. Offers: Asking/Doing/Expressing; work vs non-work; classifier validation (App. B). Takeaway: Model–human κ ranges ~0.14–0.83 across classifiers. Claude checked: Search summary."
 },
 {
  "title": "Working with AI: Measuring the Applicability of Generative AI to Occupations",
  "url": "https://arxiv.org/abs/2507.07935",
  "summary": "Microsoft Research (Tomlinson et al.) (2025) · Theme: Usage taxonomies (general) · Priority: Medium. Classifies: Conversation. Offers: User goal vs AI action, both mapped to O*NET IWAs; code public. Takeaway: Two-sided classification design. Claude checked: Search summary."
 },
 {
  "title": "AI in the Enterprise: How People Use M365 Copilot Chat",
  "url": "https://arxiv.org/abs/2605.23958",
  "summary": "Microsoft Research (Counts et al.) (2026) · Theme: Usage taxonomies (general) · Priority: Low. Classifies: One prompt + 3 context prompts per conversation. Offers: TnT-LLM intent taxonomy + O*NET IWAs at 5.5M sessions. Takeaway: Cheap at scale; criticized for no human validation. Claude checked: Search summary."
 },
 {
  "title": "Unlocking AI Usage Data for Labor Market Research",
  "url": "https://ai-usage-data.github.io/",
  "summary": "Sharp, Teutloff, Chandar, Petel, Bommasani (2026) · Theme: Standards / measurement · Priority: High. Classifies: Conversation / workflow. Offers: 8 limitations; observed vs inferred metrics; workflow unit incl. automated triggers. Takeaway: Explains why taxonomies diverge; proposes reporting standard. Claude checked: Read (project page)."
 },
 {
  "title": "Clio: Privacy-Preserving Insights into Real-World AI Use",
  "url": "https://arxiv.org/abs/2412.13678",
  "summary": "Anthropic (Tamkin et al.) (2024) · Theme: Classification method · Priority: Medium. Classifies: Conversation (facets + clusters). Offers: Summarize → facets → embed → hierarchical clusters; privacy. Takeaway: 94% accuracy on synthetic data. Claude checked: Search summary."
 },
 {
  "title": "TnT-LLM: Text Mining at Scale with LLMs",
  "url": "https://arxiv.org/abs/2403.12173",
  "summary": "Microsoft (Wan et al., KDD) (2024) · Theme: Classification method / efficiency · Priority: High. Classifies: Conversation. Offers: LLM taxonomy generation + distillation into lightweight classifiers. Takeaway: Comparable to LLM at fraction of cost; human κ reported. Claude checked: Search summary."
 },
 {
  "title": "Using LLMs to Generate, Validate, and Apply User Intent Taxonomies",
  "url": "https://arxiv.org/abs/2309.13063",
  "summary": "Microsoft (Shah, White et al.) (2025) · Theme: Classification method · Priority: Medium. Classifies: Log entries. Offers: Generate → validate → apply with humans in loop. Takeaway: Warns about LLM feedback loop without external validation. Claude checked: Search summary."
 },
 {
  "title": "From Tool to Teammate: LLM Coding Agents for Behavioral Labeling",
  "url": "https://arxiv.org/abs/2603.27440",
  "summary": "— (2026) · Theme: Classification method · Priority: Low. Classifies: Session. Offers: Coding agent iterates classifier prompt against human validation. Takeaway: κ 0.78 = human; over-iteration regresses. Claude checked: Search summary."
 },
 {
  "title": "Agentic Repository Mining: A Multi-Task Evaluation",
  "url": "https://arxiv.org/abs/2605.04845",
  "summary": "Johannes Härtel (EASE) (2026) · Theme: Agent-based classification · Priority: Medium. Classifies: Commits, reviews, repos. Offers: Agents classify via bash exploration vs pre-built context. Takeaway: Competitive accuracy; robust to size; many 'errors' are spec ambiguity. Claude checked: Abstract read."
 },
 {
  "title": "Agent-as-a-Judge: Evaluate Agents with Agents",
  "url": "https://arxiv.org/abs/2410.10934",
  "summary": "Zhuge et al. (2024) · Theme: Agent-based classification · Priority: Low. Classifies: Trajectory. Offers: Agent navigates trace instead of reading it whole. Takeaway: Basis for long-trace judging. Claude checked: Search summary."
 },
 {
  "title": "Evaluating Long-Horizon Agents Past 1M Tokens (blog)",
  "url": "https://www.judgmentlabs.ai/blogs/evaluating-long-horizon-agents",
  "summary": "Judgment Labs (2026) · Theme: Efficiency / long traces · Priority: Low. Classifies: Trajectory. Offers: Agent judge vs LLM judge cost/accuracy. Takeaway: Agent judge 42–62% cheaper >1M tokens; plain LLM fine <100K. Claude checked: Search summary."
 },
 {
  "title": "LiteTrajEval: Rubric-Guided Trajectory Evaluation for Production Agents",
  "url": "https://arxiv.org/abs/2610.03315",
  "summary": "— (2026) · Theme: Efficiency / long traces · Priority: Medium. Classifies: Trajectory. Offers: Deterministic serializer under character budget. Takeaway: Keeps task, step order, failure evidence. Claude checked: Search summary."
 },
 {
  "title": "Reducing Cost of LLM Agents with Trajectory Reduction (AgentDiet)",
  "url": "https://arxiv.org/abs/2509.23586",
  "summary": "— (2025) · Theme: Efficiency / long traces · Priority: Low. Classifies: Trajectory. Offers: Removes waste from agent context. Takeaway: 40–60% of input tokens removable. Claude checked: Search summary."
 },
 {
  "title": "Interpreting Coding Agents Through Their Behavioral Trajectories",
  "url": "https://arxiv.org/abs/2611.17440",
  "summary": "SWE-rebench team (2026) · Theme: Tool-call based classification · Priority: Medium. Classifies: Tool call. Offers: Rule-based parser → semantic actions (operation, file role, mutation, read mode). Takeaway: Code: SWE-rebench/trajectory-analyzer. Claude checked: Search summary."
 },
 {
  "title": "Efficient Intent-Based Filtering for Multi-Party Conversations",
  "url": "https://arxiv.org/abs/2503.17336",
  "summary": "Microsoft AI (Gody et al.) (2025) · Theme: Efficiency / distillation · Priority: Low. Classifies: Conversation snippets. Offers: LLM-labelled data → MobileBERT intent filter. Takeaway: Cuts LLM calls by pre-filtering. Claude checked: Search summary."
 },
 {
  "title": "Knowledge Distillation in Automated Annotation",
  "url": "https://arxiv.org/abs/2406.17633",
  "summary": "— (2024) · Theme: Efficiency / distillation · Priority: Low. Classifies: Text. Offers: Classifiers trained on LLM labels. Takeaway: Slightly below human-label training, much cheaper. Claude checked: Search summary."
 },
 {
  "title": "Generative Curation (GC-Cascade)",
  "url": "https://arxiv.org/abs/2612.02061",
  "summary": "— (2026) · Theme: Efficiency / distillation · Priority: Low. Classifies: Text. Offers: Cascade of small classifiers mimicking LLM. Takeaway: F1 0.87 agreement at ~921x throughput. Claude checked: Search summary."
 },
 {
  "title": "ProxyDrift: Privacy-Preserving Drift Detection for Large-Scale LLM Apps",
  "url": "https://arxiv.org/abs/2608.08245",
  "summary": "— (2026) · Theme: Productization / monitoring · Priority: Low. Classifies: Interaction facets. Offers: 21-dimension LLM-derived proxy schema for drift monitoring. Takeaway: Deployed at huge scale; labels not validated. Claude checked: Search summary."
 },
 {
  "title": "Claude Code /insights command (guide)",
  "url": "https://www.mindstudio.ai/blog/claude-code-insights-command-workflow-audit",
  "summary": "MindStudio (third party) (2026) · Theme: Productization / monitoring · Priority: Medium. Classifies: Session (facets). Offers: Shipped per-session classification: goal category, outcome, friction, satisfaction. Takeaway: Method undocumented by Anthropic; third-party description. Claude checked: Search summary."
 },
 {
  "title": "Tokenomics: Quantifying Where Tokens Are Used in Agentic SE",
  "url": "https://arxiv.org/abs/2601.14470",
  "summary": "Salim et al. (MSR) (2026) · Theme: Token spend by work type · Priority: Medium. Classifies: Pipeline stage. Offers: Tokens by SDLC stage in ChatDev. Takeaway: Code review 59.4% of tokens; coding 8.6%. Claude checked: Search summary."
 },
 {
  "title": "How Do AI Agents Spend Your Money?",
  "url": "https://arxiv.org/abs/2604.22750",
  "summary": "Bai et al. (2026) · Theme: Token spend by work type · Priority: Medium. Classifies: Task / round. Offers: Token drivers, variance, predictability. Takeaway: Input dominates; ~2x variance on same task; hard to predict. Claude checked: Search summary."
 },
 {
  "title": "A Comprehensive Empirical Evaluation of Agent Frameworks on SE Tasks",
  "url": "https://arxiv.org/abs/2511.00872",
  "summary": "— (2025) · Theme: Token spend by work type · Priority: Low. Classifies: Activity. Offers: Tokens by activity (execution, editing, management). Takeaway: Execution ~45–56% of tokens in repair. Claude checked: Search summary."
 },
 {
  "title": "AgentTaxo: Token Distribution of LLM Multi-Agent Systems",
  "url": "https://icml.cc/virtual/2025/49320",
  "summary": "Wang et al. (2025) · Theme: Token spend by work type · Priority: Low. Classifies: Agent role. Offers: Planner/reasoner/verifier token split. Takeaway: 'Communication tax' 2–3x input:output. Claude checked: Search summary."
 },
 {
  "title": "The Rise of AI Teammates in SE 3.0 (AIDev dataset)",
  "url": "https://arxiv.org/abs/2507.15003",
  "summary": "Li, Zhang, Hassan (2025) · Theme: PR / CI classification · Priority: Low. Classifies: Pull request. Offers: Agent PR dataset with task-type labels (v3). Takeaway: Conventional Commit task types. Claude checked: Search summary."
 },
 {
  "title": "On the Use of Agentic Coding: Empirical Study of PRs on GitHub",
  "url": "https://arxiv.org/abs/2509.14745",
  "summary": "Watanabe et al. (2025) · Theme: PR / CI classification · Priority: Low. Classifies: Pull request. Offers: Zeng et al. purpose/object commit taxonomy. Takeaway: Agent PRs more refactor/docs/tests. Claude checked: Search summary."
 },
 {
  "title": "GHAgentCI: Coding-Agent Invocations in CI Workflow Histories",
  "url": "https://arxiv.org/abs/2611.15522",
  "summary": "— (2026) · Theme: PR / CI classification · Priority: Low. Classifies: CI workflow. Offers: Detects agent workflows by content; infers tasks. Takeaway: Review 38.4%, triage 34.4%, implementation 5.7%. Claude checked: Search summary."
 },
 {
  "title": "Adopt ≠ Adapt: Longitudinal Analyses of LLM Conversations in the Wild",
  "url": "https://arxiv.org/abs/2605.29018",
  "summary": "— (2026) · Theme: Power users / autonomy · Priority: Medium. Classifies: User. Offers: Frequent vs infrequent Bing Copilot users. Takeaway: Power users differ on every dimension; WildChat skewed to power users. Claude checked: Search summary."
 },
 {
  "title": "Beyond Continuity: Context Switching in Multi-Turn Dialogue",
  "url": "https://arxiv.org/abs/2605.09268",
  "summary": "ICLR 2026 workshop (2026) · Theme: Segmentation · Priority: Low. Classifies: Turn. Offers: Pivot vs refine detection. Takeaway: Synthetic hard switches as ground truth. Claude checked: Search summary."
 },
 {
  "title": "Def-DTS: Deductive Dialogue Topic Segmentation",
  "url": "https://arxiv.org/abs/2505.21033",
  "summary": "— (2025) · Theme: Segmentation · Priority: Low. Classifies: Utterance. Offers: LLM multi-step topic shift detection. Takeaway: Dialogue segmentation baseline. Claude checked: Search summary."
 },
 {
  "title": "Beyond the session timeout",
  "url": "https://dl.acm.org/doi/10.1145/1458082.1458176",
  "summary": "Jones & Klinkner (CIKM) (2008) · Theme: Segmentation · Priority: Medium. Classifies: Query → hierarchical tasks. Offers: Hierarchical task segmentation of search logs. Takeaway: 17% interleaved, 20% hierarchical tasks; timeouts ≤70% precision. Claude checked: Search summary."
 },
 {
  "title": "Identifying task-based sessions in search engine query logs",
  "url": "https://dl.acm.org/doi/10.1145/1935826.1935875",
  "summary": "Lucchese et al. (WSDM) (2011) · Theme: Segmentation · Priority: Low. Classifies: Query → task sessions. Offers: Clustering queries into tasks. Takeaway: 74% of queries in multi-task sessions. Claude checked: Search summary."
 },
 {
  "title": "Detecting Developers' Task Switches and Types",
  "url": "https://andre-meyer.ch/wp-content/uploads/2026/05/2020-Meyer-et-al.-Detecting-Developers-Task-Switches-and-Tapes-TSE20.pdf",
  "summary": "Meyer et al. (TSE) (2020) · Theme: Segmentation · Priority: Low. Classifies: Interaction segments. Offers: Task switch detection + task types for developers. Takeaway: Pre-AI developer activity taxonomy. Claude checked: Search summary."
 },
 {
  "title": "Levels of Autonomy for AI Agents",
  "url": "https://arxiv.org/abs/2506.12469",
  "summary": "Feng, McDonald et al. (2025) · Theme: Autonomy · Priority: Low. Classifies: Conceptual. Offers: 5 levels: operator → observer. Takeaway: Framework, no session classifier. Claude checked: Search summary."
 },
 {
  "title": "Why Do Multi-Agent LLM Systems Fail? (MAST)",
  "url": "https://arxiv.org/abs/2503.13657",
  "summary": "Cemri et al. (NeurIPS) (2025) · Theme: Validation / method · Priority: Low. Classifies: Trace. Offers: Grounded-theory failure taxonomy + LLM annotator. Takeaway: Human κ from weak → 0.88 after codebook refinement. Claude checked: Search summary."
 },
 {
  "title": "Understanding Software Engineering Agents: Thought-Action-Result Trajectories",
  "url": "https://arxiv.org/abs/2506.18824",
  "summary": "Bouzenia & Pradel (ASE) (2025) · Theme: Tool-call based classification · Priority: Low. Classifies: Trajectory step. Offers: Coding of thought/action/result relations. Takeaway: Distinguished paper. Claude checked: Search summary."
 },
 {
  "title": "Sorting Things Out: Classification and Its Consequences",
  "url": "https://mitpress.mit.edu/9780262522953/sorting-things-out/",
  "summary": "Bowker & Star (MIT Press) (1999) · Theme: Subjectivity of taxonomies · Priority: Low. Classifies: —. Offers: Classic theory of classification as a social choice. Takeaway: Every category privileges a viewpoint. Claude checked: Search summary."
 },
 {
  "title": "Toward a Perspectivist Turn in Ground Truthing",
  "url": "https://arxiv.org/abs/2109.04270",
  "summary": "Cabitza, Campagner, Basile (AAAI) (2023) · Theme: Subjectivity of taxonomies · Priority: Low. Classifies: —. Offers: Disagreement as signal, not noise. Takeaway: Against forced majority labels. Claude checked: Search summary."
 },
 {
  "title": "Reliability and Inter-rater Reliability in Qualitative Research",
  "url": "https://dl.acm.org/doi/10.1145/3359174",
  "summary": "McDonald, Schoenebeck, Forte (CSCW) (2019) · Theme: Subjectivity of taxonomies · Priority: Low. Classifies: —. Offers: When IRR fits qualitative coding. Takeaway: Review of 251 papers. Claude checked: Search summary."
 },
 {
  "title": "It's Not a Bug, It's a Feature",
  "url": "https://www.st.cs.uni-saarland.de/publications/details/herzig-icse-2013/",
  "summary": "Herzig, Just, Zeller (ICSE) (2013) · Theme: Subjectivity of taxonomies · Priority: Low. Classifies: Issue report. Offers: Manual check of 7,000+ issue types. Takeaway: 33.8% of bug reports misclassified. Claude checked: Search summary."
 },
 {
  "title": "OpenTelemetry GenAI semantic conventions (overview)",
  "url": "https://greptime.com/blogs/2026-05-09-opentelemetry-genai-semantic-conventions",
  "summary": "Greptime (blog) (2026) · Theme: Standards / measurement · Priority: Medium. Classifies: Spans. Offers: invoke_agent / execute_tool / invoke_workflow spans. Takeaway: Standard instrumentation for token attribution. Claude checked: Search summary."
 }
];
