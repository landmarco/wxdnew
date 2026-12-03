/*
schedule formatting flow:

full names in format "(First) First.Last (Last)"

.csv of full names, saved via Tina into content/schedule/schedule.yaml (csv field)
			|
			v
lib/schedule/scheduleParser.js reads .csv, returns 2D array of full names,
note specialty shows prefixed with [SP], strip "[SP] " from the name, note indices
strip header row and first column, note header information (day names, hour labels)
			|
			v
pages/api/schedule-fullName-lookup.js takes 2D array of full names, queries MySQL: plmanager/users for matching first + last names,
returns 2D array of primary keys "ID" (or "first name + last name" if no match is found)
			|
			v
pages/api/schedule-djName-lookup.js takes 2D array of primary keys, queries MySQL: plmanager/users for matching IDs,
returns 2D array of DJ names (or skip querying and return "[NO USER FOUND] first name + last name" if no match is found)
			|
			v
components/WeeklySchedule.js receives 2D array of DJ names, renders weekly grid (including multi-hour show logic)
also receives specialty show indices to apply special styling, and header information for day names and hour labels

all of this via getStaticProps in pages/[slug].js for build-time rendering, revalidating every 24 hours or with new schedule upload
and widgetized in tina/collections/page.js, allowing schedule to be added anywhere on the site from TinaCMS
*/

const fs = require("fs")
const path = require("path")
const {parse} = require("csv-parse/sync")
const yaml = require("js-yaml")

function parseSchedule() {
	// The CSV lives in the `csv` field of a Tina document (see
	// tina/collections/schedule.js for why it isn't a plain .csv upload).
	const scheduleFilePath = path.join(process.cwd(), "content", "schedule", "schedule.yaml")
	// explicit parse guardrails keep schedule errors actionable at build/runtime
	if (!fs.existsSync(scheduleFilePath)) {
		throw new Error("SCHEDULE_PARSE_FILE_MISSING: content/schedule/schedule.yaml")
	}

	// Hand edits usually break this by un-indenting or tab-indenting a CSV row
	// under `csv: |`; js-yaml rejects both rather than silently dropping rows.
	let doc
	try {
		doc = yaml.load(fs.readFileSync(scheduleFilePath, "utf-8"))
	} catch (err) {
		throw new Error(
			`SCHEDULE_PARSE_BAD_YAML: content/schedule/schedule.yaml (every CSV line must be indented two spaces under "csv: |"): ${err.message.split("\n")[0]}`
		)
	}
	const csvData = typeof doc?.csv === "string" ? doc.csv : ""
	if (!csvData.trim()) {
		throw new Error("SCHEDULE_PARSE_EMPTY_FILE: content/schedule/schedule.yaml has no csv data")
	}

	const parsedArray = parse(csvData, {
		columns: false,
		trim: true
	})

	if (!Array.isArray(parsedArray) || parsedArray.length < 2) {
		throw new Error("SCHEDULE_PARSE_BAD_ROWS: need header row plus at least one schedule row")
	}

	const firstRowWidth = Array.isArray(parsedArray[0]) ? parsedArray[0].length : 0
	if (firstRowWidth < 2) {
		throw new Error("SCHEDULE_PARSE_BAD_COLUMNS: need hour column plus at least one day column")
	}

	// normalize every cell once so downstream lookups can assume strings
	const fullArray = parsedArray.map((row, rowIndex) => {
		if (!Array.isArray(row) || row.length !== firstRowWidth) {
			throw new Error(`SCHEDULE_PARSE_RAGGED_ROW: row ${rowIndex + 1} has inconsistent width`)
		}
		return row.map((cell) => String(cell ?? "").trim())
	})

	const scheduleCarrier = [
		// headerRow includes value of corner cell A1, but is removed from hourColumn
		fullArray[0], //headerRow
		fullArray.map(row => row[0]).slice(1), //hourColumn
		[], //specialtyShowIndices (in case special formatting)
		fullArray.slice(1).map(row => row.slice(1)), //showOnlyArray --> at first, contains First.Last --> becomes DjNames
		[], //idGrid
		[], //displayOverrideGrid: custom display names for [X]/[SP] cells, so their
		   //shown text survives even when a DJ id is pinned for the click-through
		[] //searchGrid: { terms, djIds } for cells pinned to quoted search terms,
		   //null for every other cell (see lib/schedule/cellPin.js)
	]

	/*
	Cell conventions (see id-lookup.js):
	  "Last, First"                 -> looked up to a DJ id by name
	  "[SP] Show w/ Host"           -> specialty show (highlighted), custom display, no id
	  "[X] Custom Name"             -> custom display, skip name lookup, no id
	  "<anything> | <id>"           -> pins that DJ id for the click-through, keeping
	                                   the left-hand text as the display. Works with
	                                   any of the above (e.g. "[SP] Show w/ Host | 730").
	  "<anything> | <id>,<id>,..."  -> a show with multiple DJs; the click-through
	                                   links to all of them (e.g. "[X] Duo | 665,223").
	                                   The /fix-schedule-grid tool writes these pins.
	  '<anything> | "text"'         -> click-through searches show names for "text"
	                                   instead of linking to one DJ, e.g.
	                                   '[SP] Local Music Hour | "local music hour"'.
	  '<anything> | "a", "b", <id>' -> searches for EITHER term and folds in that
	                                   DJ's shows too. Quoted = search term, bare
	                                   number = DJ id; mix freely.
	*/

	/* search for specialty shows <moved to id-lookup.js
	for (let i = 1; i < fullArray.length; i++) {
		for (let j = 1; j < fullArray[i].length; j++) {
			if (fullArray[i][j].startsWith("[SP] ")) {
				scheduleCarrier[2].push([i - 1, j - 1])
				fullArray[i][j] = fullArray[i][j].substring(5) // strips "[SP] " from the name
			}
		}
	}
	*/

	return scheduleCarrier
}

module.exports = {parseSchedule}
