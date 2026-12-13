// Each chapter refers to a capture from opportunity-guide-screens.mjs.
export const applicant = {
  file:'Applicant', title:'Applicant guide',
  intro:'From institutional evidence to a shortlist of climate projects, funding options and an expert assessment.',
  links:[['Open dashboard','/dashboard/applicant'],['My opportunities','/my/opportunities']],
  pages:[
    ['home','Workspace · Dashboard','Find your next action','The dashboard counts assessments, project ideas and review requests separately.',[
      ['Start from your dashboard','Find Avera Opportunity Intelligence. Select Manage assessments to start or resume work. You can also use Project Development in the navigation menu.'],
      ['Open the right list','Project ideas opens My opportunities. The other counters take you to your assessments. Research in progress includes jobs that are queued or already running.'],
      ['Check replies first','If Replies needed is above zero, open Review updates. Match the institution, market and revision before responding. An earlier revision can still need a reply.'],
    ],['Why the counts differ','One assessment can produce several project ideas or none. One expert request covers a report, even when you select several projects.']],
    ['list','Workspace · Assessments','Start or resume an assessment','Use the status and the action underneath it to decide which record to open.',[
      ['Search before creating a record','Use Search assessments to find your institution or market. Open a row to continue the draft, check research progress or read the report.'],
      ['Choose New assessment for a separate brief','Gather your mandate, strategy, credit policy and records of completed work. Identify the pages that show who did what, where and when.'],
      ['Keep the revision number','A saved change to confirmed inputs creates a new revision. Previous completed reports remain under Report and expert review history.'],
    ],['Example used here','A development bank is considering irrigation finance for farming cooperatives in Kenya. The bank needs to show its actual lending role before exploring funding options.']],
    ['institution','Step 1 · Institution and evidence','Describe your track record','Check profile values before relying on them in research.',[
      ['Confirm your identity','Check the legal name, institution type and headquarters country. The project country comes later. Complete the fields marked with an asterisk.'],
      ['Describe demonstrated experience','Under Mandate and demonstrated experience, name a completed activity, your responsibility and a documented result. Distinguish your own work from a partner’s.'],
      ['Save before leaving','Use Save draft if you need more time. Save and continue checks required answers and takes you to the next step.'],
    ],['Write a checkable statement','“Our bank financed irrigation equipment through three cooperatives in 2025. See the annual report, page 3.” Do not present total assets as money available for a new project.']],
    ['files','Step 1 · Supporting evidence','Choose the files for research','A ticked checkbox includes a file. The sample number shows its position in the reading order.',[
      ['Upload, then select','Use Upload authorised documents or an existing file. Tick each file you want included. Uploading alone does not select it. Accepted types: PDF, DOCX, XLSX and CSV, up to 25 MB per file.'],
      ['Check the sample','Only the first four supported selections are sampled. PDF and Office text extraction requires files of 8 MiB or less. Deselect lower priority files to change the sample.'],
      ['Make key facts easy to find','Sampling covers the start of a CSV, the first four PDF pages, the first 16 non-empty Word paragraphs or the first two visible worksheets. Keep dates, units and headings with the figures.'],
    ],['If the key evidence is on page 60','Provide an authorised extract that preserves the source title, original page number and any conditions. Verify the quoted passage in the finished report.']],
    ['market','Step 2 · Market and role','Set the project market and your role','The target country guides policy checks and the search for comparable projects.',[
      ['Choose the project location','Select a country for automatic checks of national policy. Enter region is available for a broader brief, but a region alone cannot establish a national policy link.'],
      ['Describe your role','Choose a preferred role and record your existing presence and operating capacity. Identify established partners separately from discussions.'],
      ['Record limits','Project size means the total indicative cost. Use Unknown if needed. List legal constraints and select any funding routes you want excluded.'],
    ],['Check before continuing','A headquarters address is not proof of permission to operate abroad. Identify any approvals still needed and who can verify them.']],
    ['scope','Step 3 · Opportunity scope','Choose the research question','Choose a focused assessment when you already have an idea to test.',[
      ['Explore or test','Open Opportunity Scan explores ideas based on the evidence. Focused Opportunity Assessment requires a description of your idea, geography, intended beneficiaries or constraints.'],
      ['Set your objective','Select the primary objective, sectors and climate focus. Adaptation addresses climate risks; mitigation reduces emissions. Cross-cutting projects address both.'],
      ['Describe preparation resources','Estimate your own contribution and the team available to prepare the project. These are working assumptions. Select Save and continue.'],
    ],['Example brief','“Can cooperative loans help small farms install water-efficient irrigation in Kenya? Check who could finance equipment and what evidence is missing.”']],
    ['confirm','Step 4 · Confirm evidence','Check the sample and give consent','Review the document list and processing choices before confirming.',[
      ['Check inputs and file names','Expand Assessment inputs. Use Edit to correct an earlier section. Check which documents are outside the sample or too large to read.'],
      ['Handle scanned pages','For eligible uploaded PDFs, use Read scanned pages on this device for free local OCR. Check names, columns, signs and units. Remove incorrect transcripts. A blank is not zero.'],
      ['Confirm deliberately','Review any optional external processing choices and the files they would transfer. Tick the main consent box and select Confirm evidence. This records consent; the next action starts research.'],
    ],['When the file is sensitive','Only share authorised material. Local OCR keeps transcription on the device; confirming saves the selected transcripts for manual review. External processing has separate consent controls.']],
    ['progress','Step 5 · Research progress','Start and monitor research','The progress view shows the current stage and completed checks.',[
      ['Start the analysis','After confirmation, select Start opportunity research. If the assessment says Ready to start, it is still waiting for this action.'],
      ['Return when convenient','You may leave the page. Reopen the assessment to check the ten stages or use Refresh research status. If a retry time appears, the system will retry automatically.'],
      ['Recover from a stopped run','If the status is Failed, open Research status details. Review the inputs, select Edit assessment, save a new revision and confirm consent before trying again.'],
    ],['No project ideas?','Open the AI research report and review the evidence gaps. A project needs documented institutional capability and current policy evidence. An empty shortlist is not a funding rejection.']],
    ['results','Steps 6–7 · Results and export','Read and save your report','Open a project link for the individual opportunity or continue down the report for the full assessment.',[
      ['Begin with the decision','Open AI research report. Read the investment committee brief and check the suggested action, owner and timing for each project.'],
      ['Inspect the underlying evidence','Use Opportunity for activities and beneficiaries, Funding pathways for conditions, Evidence gaps for preparation work and Research log for passages and links.'],
      ['Save the right version','Preview and export shows the research PDF. Download AI research PDF saves a copy; Export research data (JSON) is for structured data. Expert assessments have a separate download.'],
    ],['Before sharing','Check the research revision and date. Label AI findings as preliminary. If an expert assessment exists, read its latest version before relying on a recommendation.']],
    ['priority','My opportunities · Shortlist','Understand priority projects','The label below each description identifies the source of the priority.',[
      ['Open the shortlist','Select Project ideas on your dashboard or My opportunities in the menu. The list uses the latest completed research for each assessment.'],
      ['Identify who chose the project','Your selection for expert review means you prioritised it. An AI suggestion is preliminary. Expert recommendation means the published reviewer recommended the project.'],
      ['Compare activities','Read the short description under each title. Open the project for the full activity and conditions. Search All opportunities by title, description or market, or filter by Reply needed.'],
    ],['Do not assume priority means approval','A project you selected can still be on hold. The latest published expert assessment takes precedence. Excluded projects and those requiring restructuring are not highlighted as priorities.']],
    ['scores','My opportunities · Interpretation','Read scores without overranking','Coverage, confidence and the opportunity score answer different questions.',[
      ['Read the decision first','Readiness describes the stage of development. AI decision indicates whether to advance, wait for evidence, restructure or stop. Check for a separate expert decision.'],
      ['Compare the evidence indicators','Blue shows the share of weighted dimensions that could be scored. Teal describes evidence confidence. Neither is the probability of receiving funding.'],
      ['Use the gold score carefully','A range shows the possible values while dimensions are unknown. It is not a final ranking. Use the Decision tab to inspect each dimension and its supporting references.'],
    ],['Example','A range of 42–72 with 70% coverage leaves 30% of the score unresolved. Do not use 72 or the midpoint as a final score.']],
    ['funding','Funding pathways · Recommendations','Compare funding institutions','Recommended Funding Institutions groups options by their role for this project.',[
      ['Start with the strongest options','Open Decision or Funding pathways. Read Why it fits and Next step for each institution. Compare primary and alternative options separately from complementary support.'],
      ['Check the published terms','Open Conditions and checks. Follow the source links to confirm current eligibility, amounts, dates and access requirements. Use How to apply when the cited source provides that link.'],
      ['Identify unresolved questions','A published ceiling is not a proposed request amount. Keep routes awaiting verification separate from recommendations. Check the stated reason for each exclusion.'],
    ],['Before a meeting','Record the instrument, cited condition, missing proof, owner and next contact. A guarantee or preparation service does not replace the project’s main source of capital.']],
    ['gcf','Green Climate Fund · Organisation forms','Continue your GCF forms','In this example, Pre-screening is new and a Readiness draft already exists.',[
      ['Find the organisation panel','Look below a supported Green Climate Fund, Simplified Approval Process or Project Preparation Facility recommendation. Use the latest published expert version if available.'],
      ['Choose the accreditation route','For your own accreditation, start or continue Pre-screening. Accreditation opens after a pass. If a form was submitted, check the organisation dashboard for status or feedback.'],
      ['Consider Readiness separately','Use Start or Continue Readiness if your organisation seeks capacity support. Readiness is optional. Your organisation can also explore working with an existing accredited entity.'],
    ],['One organisation, several projects','AVERA manages the submission of your proposal to the GCF on your behalf. The same organisational forms serve multiple projects. If no organisation is linked, contact AVERA.']],
    ['gaps','Project detail · Evidence gaps','Turn conditions into a work plan','The roadmap links preparation phases to the checks relevant to the selected project.',[
      ['Start with the next check','Open Decision. Note the most urgent issue, who owns it and when to investigate. In Evidence gaps, match its reference to the preparation roadmap.'],
      ['Collect specific proof','For each issue, check how to verify it and what it unlocks. Separate shared requirements from checks specific to one project.'],
      ['Trace the claim','Open Research log. Compare the original quotation with the interpretation. A comparable project can indicate overlap; it cannot establish unmet demand or a financier’s interest.'],
    ],['Example deliverable','Ask the legal team for the approved lending policy, the exact paragraph covering cooperatives and a note on any required board approval.']],
    ['validation','Step 8 · Expert validation','Request an expert assessment','One request covers the report. Select one to three priority projects.',[
      ['Open Expert validation','From a project or the assessment, expand Request an expert review (optional). Check expected timing and any displayed fee.'],
      ['Set priorities','Choose up to three projects. Ask specific questions and attach up to three extra PDF, DOCX, XLSX or CSV files, each no larger than 25 MB. The reviewer sees the full report.'],
      ['Send once','Review the scope, sharing consent and any fee. Select Submit for expert validation. Look for confirmation and check Refresh validation status for updates.'],
    ],['A useful question','“Can our bank act as the financial intermediary under the attached policy? Which access conditions must we verify before discussing the project with a funder?”']],
    ['reply','Follow-up · Messages and versions','Reply and compare expert reports','Reply needed pauses review. The current question appears above the reply box.',[
      ['Find the request','Open Replies needed on the dashboard, then Review updates. Alternatively, open the relevant project. Check the institution, revision and selected projects.'],
      ['Respond with evidence','Enter up to 4,000 characters in Your reply. Cite the file, date and section. Select Reply to reviewer and check the confirmation. Review request and messages retains the conversation.'],
      ['Check the final decision','When the expert assessment is ready, download the latest expert PDF. Use Report and expert review history to compare versions. Record the decision, conditions, risks and next action.'],
    ],['Keep both records','The AI research PDF preserves the original analysis. Keep the matching research revision and expert version together so your team can explain any changes.']],
  ],
};

export const admin = {
  file:'Admin-Expert', title:'Administrator & expert guide',
  intro:'Monitor demand, assign requests, check the evidence and publish an assessment the applicant can act on.',
  links:[['Admin dashboard','/dashboard/overview'],['Expert reviews','/settings/opportunity-reviews']],
  pages:[
    ['overview','Administration · Dashboard','Monitor incoming work','Each counter opens the corresponding filter in Expert reviews.',[
      ['Open the dashboard','Use Avera Opportunity Intelligence to check requests. Select Unassigned for new work, Assigned or in review for active cases, or Waiting for applicant for open questions.'],
      ['Know the scope','Superadmins see all review requests. Administrators see unassigned requests and their own assignments. External experts see only assigned work in Opportunity reviews.'],
      ['Separate research from requests','An AI analysis enters the queue only when the applicant requests an expert review. Use Opportunity Intelligence Analytics to measure research activity across the service.'],
    ],['Check the right count','A request can cover up to three priority projects. Publishing a corrected version does not create another request. Use Refresh to update the dashboard.']],
    ['chart','Administration · Analytics','Read the institution ranking','Illustrative data: 24 of 40 projects include GCF. The three coloured segments add up to 24.',[
      ['Choose the population','On the dashboard, open Opportunity Intelligence Analytics. Select Last 30 days, Last 90 days or All time. Switch between AI research and Published expert reviews.'],
      ['Read each horizontal bar','The count is the number of projects naming this provider. The percentage uses all projects in the selected view. Green shows primary, blue alternative and gold complementary support.'],
      ['Inspect the full ranking','The initial list shows up to ten institutions or programmes. Use Show all when more are available. Pending routes, exclusions and generic instruments do not count.'],
    ],['How to interpret the chart','GCF, SAP and PPF count once per project under GCF, in the strongest role. Several providers can appear on one project, so percentages can total more than 100%. Frequency does not measure approvals or funding volume.']],
    ['conversion','Administration · Analytics','Measure demand and conversion','The lower dashboard cards report analysis volume, projects, review requests and conversion.',[
      ['Check the period','The date filter uses the start date of completed analyses. Demo data is excluded. Analyses count completed runs, while project counts use the latest completed revision of each assessment within the period.'],
      ['Calculate conversion','The numerator is distinct users who requested expert review of those analyses. The denominator is all distinct users with completed analyses in the period. Six of sixteen users means 37.5% conversion, even if they sent eight requests.'],
      ['Read the project mix','Projects by climate focus separates adaptation, mitigation, cross-cutting and unspecified. The AI and expert toggle changes the ranking, not these overall activity totals.'],
    ],['Compare like with like','The expert view includes only projects from reports with published reviews and uses the latest review. Compare the denominators before explaining differences. An empty chart means no supported recommendations in that selection.']],
    ['queue','Review queue · Access','Find the correct request','The queue shows the institution, revision, request time in UTC, reviewer and progress.',[
      ['Open the queue','Administrators: choose Project Development → Expert reviews. External experts go directly to Opportunity reviews after sign-in. Select Refresh queue for new assignments.'],
      ['Find the exact case','Search by institution, country, status or assessment ID. Use All, Unassigned, Active, My reviews, Waiting for client or Validated as available. Expand Revision details to check the edition.'],
      ['Interpret progress','The seven milestones cover assignment, start, saved evidence decisions, concept decisions, financing decisions, assessment and publication. Only publication reaches 7/7.'],
    ],['A flag is a prompt to investigate','Review the source and uncertainty before drawing a conclusion. A low confidence value alone is not a reason to reject the project.']],
    ['assign','Administration · Assignment','Assign an individual reviewer','The assignment controls are attached to a specific request, not the entire queue.',[
      ['Set up the account','Use User management to give a contracted reviewer the External expert role. Each reviewer needs an individual active account. External experts cannot assign themselves or administer the catalogue.'],
      ['Assign the request','Administrators can choose Assign to me for unassigned work. A superadmin can select Assign to another reviewer, search for an active account and confirm with Assign reviewer.'],
      ['Verify the handover','Refresh the queue and check the reviewer name. The assigned person opens the case with Open review. Reassignment changes access; a previous reviewer’s private draft is not transferred.'],
    ],['If the request is missing','Check the current filter and account role. A paused request may remain under Waiting for client after reassignment. Ask a superadmin to verify ownership.']],
    ['policy','Administration · Country policies','Check national policy evidence','Country policy sources separates automatic research from the manual registry.',[
      ['Choose a country','Open Project Development → Country policy sources. Select Target country, then View saved results. Check the last search, gaps, publication links and effective period.'],
      ['Refresh when necessary','Select Refresh policies to run an independent check. Current results can be reused for up to seven days. Without a verified priority, the next on-demand check can retry after six hours.'],
      ['Verify the publication','Confirm the country, issuing authority, adoption or formal submission, effective dates and exact measure. Only current adopted policies can support a new concept.'],
    ],['No verified priority','Do not treat a proposal as adopted or an expired plan as current. Look for an official source before adding an excerpt. Refreshing does not revise an earlier report.']],
    ['manual','Administration · Manual registry','Register an official excerpt','Use Add manual source for a new record or Edit beside an existing record.',[
      ['Identify the publication','In Manual registry, select Add manual source. Enter the country, policy status, document title and issuing authority.'],
      ['Record a verifiable citation','Paste the official HTTPS document link and the exact passage. Include its page or section, units and qualifications. Record the effective start and end dates.'],
      ['Save and check','Select Save source. Use Reload and search for the record. Reopen it and verify that another reviewer can find the passage. Cancel closes without saving.'],
    ],['When two records refer to one publication','Reviewed manual excerpts take precedence over automatic findings from the same publication. Keep the official URL consistent and preserve distinct sections.']],
    ['taxonomy','Administration · Financing catalogue','Maintain funding pathways','Expand Funding taxonomy below the review queue, then load the current rules.',[
      ['Inspect the current version','Select Load current rules. Search by route, category or instrument and expand a pathway. Check its source URL, verified excerpt, question and revalidation date.'],
      ['Prepare a revision','Use Add pathway or, when available, Add missing pathways to draft. Use comma-separated values, ISO alpha-2 country codes and the exact intake options. Leave unknown filters blank.'],
      ['Publish intentionally','Review additions and removals, then select Publish taxonomy revision. Keep a note of the version used by each report. Published reports preserve their original research.'],
    ],['Evidence still matters','A catalogue entry is a research lead. It does not prove access to finance. Verify the current official terms and their application to the specific project.']],
    ['request','Expert · Request','Start a review and ask a question','Request contains the scope, submitted documents, questions and audit history.',[
      ['Accept the assignment','Select Open review. Confirm the institution, research revision, consent and priority projects. Check the attachments, applicant questions and evidence flags. Select Start review when assigned.'],
      ['Ask for a specific missing fact','In Request, enter Information needed from client. State the document, date or passage required. Select Request information and pause review.'],
      ['Resume after the reply','Refresh the queue. Open the case again and inspect the response and Audit timeline. Verify the reply against evidence before resolving any related claims.'],
    ],['Example question','“Please identify the date and paragraph of the policy that authorises cooperative lending. Does it also permit guarantees?” Save review draft before leaving the workspace.']],
    ['research','Expert · Research','Read the original analysis','The investment committee brief brings together decisions, score coverage, confidence and next checks.',[
      ['Establish the baseline','In Research, select Download preliminary report (PDF). Check the edition and cited sources. Read the investment committee brief before examining each project.'],
      ['Test the proposed role','Compare documented experience with the proposed activity and beneficiaries. Separate a lender from a borrower and a potential partner from a confirmed counterparty.'],
      ['Read the indicators separately','Coverage concerns scored dimensions. Confidence concerns evidence support. Readiness concerns development stage. A score range is not a final ranking or likelihood of approval.'],
    ],['Use the project tabs','Decision, Opportunity, Funding pathways, Evidence gaps and Research log refer to the selected concept. Match each verification action to its owner and relevant roadmap phase.']],
    ['evidence','Expert · Evidence','Resolve claims and source checks','Open a flagged check to compare the interpretation with the underlying passage.',[
      ['Explain unsupported interpretations','Under Evidence checks, record what the evidence establishes and what remains unresolved. A note does not automatically correct a score or a financing finding.'],
      ['Review each claim','In Claim review choose Accept, Modify, Reject or Insufficient evidence. For a modification, enter the revised claim and explain the change. Verify original units, dates and qualifications.'],
      ['Handle exceptions','Check transcribed figures against the original page. An unverified scan needs a note even when accepted. If information is missing, use Request to ask the client, then resolve the claim before publication.'],
    ],['Bulk acceptance has limits','Use Accept unflagged document claims and save only after checking those claims. It does not resolve every flag or substitute for the remaining expert decisions.']],
    ['concepts','Expert · Concepts','Review the project and its gates','Expand every concept. A priority rank and a recommendation are separate decisions.',[
      ['Rank and explain','Give each concept a unique rank from 1 to the number of concepts. Select status and readiness. Explain your reasoning, proposed role, activities, partners, risks, indicators and blockers.'],
      ['Decide each gate independently','Check legal capacity, mandate, counterparty, country ownership, integrity, safeguards, additionality and consent. Use pending or not initiated when appropriate. Do not infer consent or endorsement.'],
      ['Correct scores with evidence','Under Dimension scores select Correct dimension. Cite supporting evidence and give a reason. Keep an unsupported score unknown. Select Use preliminary finding to undo a correction.'],
    ],['Before recommending a project','Recommended requires a supported advance decision. A failed gate can require restructuring or exclusion. Missing evidence is not a zero score.']],
    ['financing','Expert · Financing','Check every funding option','Pathway decisions and Financing criteria serve different purposes. Complete both where evidence permits.',[
      ['Decide the fit','Review each project and route. Confirm, downgrade or exclude it as appropriate. Record conditions, rationale, owner and whether external confirmation is needed. Retain applicable exclusions.'],
      ['Verify the criteria','Open Financing criteria and select Record a finding only when supported. Choose Met or Not met, select a cited passage and explain how it applies. Use Return to unknown if proof is missing.'],
      ['Check the designation','Separate primary and alternative capital from complementary preparation or guarantees. Leave routes conditional or excluded if no capital provider is supported.'],
    ],['Check GCF access separately','A preparation facility is not implementation capital. Verify the access route and national requirements. AVERA manages the submission for the applicant; a recommendation is not funding approval.']],
    ['assessment','Expert · Assessment and follow-up','Publish and verify the assessment','Pending evidence or financing items link back to the sections that need attention.',[
      ['Write the assessment','Complete the scope, conditions, risks and next engagement. Choose the expert disposition. Document evidence references, score changes, remaining uncertainty and the reason for the decision.'],
      ['Save, then publish','Save review draft keeps work private. Resolve outstanding items. Select Publish expert version to applicant and verify the resulting version number. If another reviewer changed the case, reopen the latest revision.'],
      ['Confirm delivery','Open the case under Validated. In Research, expand the published version and download the expert PDF. Check citations, conditions and changes. Review Audit timeline and explain any later correction in a new version.'],
    ],['Pilot measurements, when available','In Request, gate agreement uses the first published review. Record paired manual and assisted minutes once, for equal evidence, scope and deliverables. Exclude waiting time. Use an anonymous case number for the JSON export.']],
  ],
};
