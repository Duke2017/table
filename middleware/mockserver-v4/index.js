const fs = require("fs");
const path = require("path");
const url = require("url");
const crypto = require("crypto");
const LABELS_BY_LANGUAGE = require("./labels");

const METADATA_PATH = path.join(__dirname, "..", "..", "webapp", "localService", "metadata.xml");
const MOCKDATA_PATH = path.join(__dirname, "..", "..", "webapp", "localService", "mockdata", "Products.json");
const FIELD_CONFIG_PATH = path.join(__dirname, "..", "..", "webapp", "localService", "mockdata", "FieldConfigs.json");

// Mimics how a real OData V4 backend (e.g. SAP Gateway) localizes $metadata: the client
// (UI5) automatically sends "sap-language" based on the user's language, and the server
// returns the same annotations with translated String values for that language.
function localizeMetadata(sXml, sRequestedLanguage) {
	const sLang = String(sRequestedLanguage || "").toLowerCase().split("-")[0];
	const oOverrides = LABELS_BY_LANGUAGE[sLang];
	if (!oOverrides) {
		return sXml;
	}

	let sResult = sXml;

	Object.keys(oOverrides.properties || {}).forEach((sProp) => {
		const sValue = oOverrides.properties[sProp];
		const oRegex = new RegExp(
			"(Target=\"com\\.poc\\.product\\.Product/" + sProp + "\">\\s*<Annotation Term=\"Common\\.Label\" String=\")[^\"]*(\")"
		);
		sResult = sResult.replace(oRegex, "$1" + sValue + "$2");
	});

	if (oOverrides.headerInfo) {
		if (oOverrides.headerInfo.typeName) {
			sResult = sResult.replace(
				/(<PropertyValue Property="TypeName" String=")[^"]*(")/,
				"$1" + oOverrides.headerInfo.typeName + "$2"
			);
		}
		if (oOverrides.headerInfo.typeNamePlural) {
			sResult = sResult.replace(
				/(<PropertyValue Property="TypeNamePlural" String=")[^"]*(")/,
				"$1" + oOverrides.headerInfo.typeNamePlural + "$2"
			);
		}
	}

	return sResult;
}

// splits a $filter/logical expression on a top-level keyword (" and " / " or "),
// ignoring occurrences inside parentheses or string literals
function splitTopLevel(sExpr, sKeyword) {
	const aParts = [];
	let iDepth = 0;
	let bInString = false;
	let sCurrent = "";
	const sPattern = " " + sKeyword + " ";

	for (let i = 0; i < sExpr.length; i++) {
		const ch = sExpr[i];
		if (ch === "'") {
			bInString = !bInString;
		}
		if (!bInString) {
			if (ch === "(") {
				iDepth++;
			} else if (ch === ")") {
				iDepth--;
			}
		}
		if (!bInString && iDepth === 0 && sExpr.substr(i, sPattern.length).toLowerCase() === sPattern.toLowerCase()) {
			aParts.push(sCurrent);
			sCurrent = "";
			i += sPattern.length - 1;
			continue;
		}
		sCurrent += ch;
	}
	aParts.push(sCurrent);
	return aParts;
}

function unwrapParens(sExpr) {
	sExpr = sExpr.trim();
	if (sExpr.charAt(0) === "(" && sExpr.charAt(sExpr.length - 1) === ")") {
		return sExpr.substring(1, sExpr.length - 1);
	}
	return sExpr;
}

// evaluates a single atomic OData V4 filter expression against one entity,
// e.g. contains(Category,'Acc'), Availability eq true, Category eq 'Audio'
function evaluateAtomic(sAtomic, oEntity) {
	const oContains = /^contains\(([\w]+),'([^']*)'\)$/i.exec(sAtomic);
	if (oContains) {
		const sValue = String(oEntity[oContains[1]] || "").toLowerCase();
		return sValue.indexOf(oContains[2].toLowerCase()) !== -1;
	}

	const oEq = /^([\w]+)\s+eq\s+(.+)$/i.exec(sAtomic);
	if (oEq) {
		const sField = oEq[1];
		const sRaw = oEq[2].trim();
		if (sRaw === "true" || sRaw === "false") {
			return oEntity[sField] === (sRaw === "true");
		}
		if (/^'.*'$/.test(sRaw)) {
			return String(oEntity[sField]) === sRaw.slice(1, -1);
		}
		return String(oEntity[sField]) === sRaw;
	}

	return true;
}

function evaluateFilter(sFilter, oEntity) {
	sFilter = unwrapParens(sFilter);
	const aOrGroups = splitTopLevel(sFilter, "or");
	return aOrGroups.some((sOrGroup) => {
		const aAndTerms = splitTopLevel(unwrapParens(sOrGroup), "and");
		return aAndTerms.every((sTerm) => evaluateAtomic(unwrapParens(sTerm).trim(), oEntity));
	});
}

function applyOrderBy(aData, sOrderBy) {
	const aTerms = sOrderBy.split(",").map((s) => {
		const aParts = s.trim().split(/\s+/);
		return { field: aParts[0], desc: aParts[1] === "desc" };
	});
	return aData.slice().sort((a, b) => {
		for (const oTerm of aTerms) {
			const x = a[oTerm.field];
			const y = b[oTerm.field];
			if (x < y) {
				return oTerm.desc ? 1 : -1;
			}
			if (x > y) {
				return oTerm.desc ? -1 : 1;
			}
		}
		return 0;
	});
}

function jsonResponse(statusCode, oBody) {
	const sBody = JSON.stringify(oBody);
	return {
		status: statusCode,
		headers: {
			"Content-Type": "application/json;odata.metadata=minimal;charset=utf-8",
			"OData-Version": "4.0"
		},
		body: sBody
	};
}

// Effort is derived from Price (Attr4) and persisted on the record instead of being
// recomputed on every read - see the Effort property and its Common.SideEffects
// annotation on Attr4 in metadata.xml, which tells the UI5 v4 model to re-fetch Effort
// after a PATCH of Attr4 picks up the new value computed here.
const EFFORT_MULTIPLIER = 2;

function computeEffort(oEntity) {
	const fPrice = parseFloat(oEntity.Attr4) || 0;
	return (fPrice * EFFORT_MULTIPLIER).toFixed(2);
}

// In-memory only: edits made through the UI (e.g. the editable Price parameter) are kept
// for the lifetime of the mock server process and never written back to the JSON fixture
// on disk, so the tracked mock data stays clean across restarts.
let aProductsCache = null;

function loadProducts() {
	if (!aProductsCache) {
		aProductsCache = JSON.parse(fs.readFileSync(MOCKDATA_PATH, "utf-8"));
		aProductsCache.forEach((oEntity) => {
			oEntity.Effort = computeEffort(oEntity);
		});
	}
	return aProductsCache;
}

// Handles a single logical OData request (method + path+query, no host/mount prefix)
// and returns { status, headers, body }. Used both for direct requests and for each
// individual sub-request unpacked from a $batch multipart payload.
function handleODataRequest(sMethod, sUrl, oBody) {
	// Batch sub-request URLs are relative to the service root without a leading slash
	// (e.g. "Products?$top=2"), unlike top-level request URLs.
	if (sUrl.charAt(0) !== "/") {
		sUrl = "/" + sUrl;
	}
	const oParsedUrl = url.parse(sUrl, true);
	const sPath = oParsedUrl.pathname;
	const oQuery = oParsedUrl.query;

	if (sMethod === "HEAD" && (sPath === "/" || sPath === "")) {
		return { status: 200, headers: { "Content-Type": "application/json;charset=utf-8", "OData-Version": "4.0" }, body: "" };
	}

	// Supports in-place edits of editable parameter columns (e.g. Price/Attr4) so the UI5
	// V4 model's two-way bindings don't fail their batch PATCH and roll back the value.
	if (sMethod === "PATCH") {
		const oPatchKeyMatch = /^\/Products\('([^']+)'\)$/.exec(sPath);
		if (!oPatchKeyMatch) {
			return { status: 404, headers: {}, body: "" };
		}
		const oEntity = loadProducts().find((o) => o.ProductID === oPatchKeyMatch[1]);
		if (!oEntity) {
			return jsonResponse(404, { error: { code: null, message: "Not found" } });
		}
		Object.assign(oEntity, oBody || {});
		if (oBody && Object.prototype.hasOwnProperty.call(oBody, "Attr4")) {
			oEntity.Effort = computeEffort(oEntity);
		}
		return { status: 204, headers: { "OData-Version": "4.0" }, body: "" };
	}

	if (sMethod !== "GET") {
		return { status: 404, headers: {}, body: "" };
	}

	if (sPath === "/$metadata") {
		const sMetadata = fs.readFileSync(METADATA_PATH, "utf-8");
		const sLocalized = localizeMetadata(sMetadata, oQuery["sap-language"]);
		return { status: 200, headers: { "Content-Type": "application/xml;charset=utf-8", "OData-Version": "4.0" }, body: sLocalized };
	}

	if (sPath === "/" || sPath === "") {
		return jsonResponse(200, {
			"@odata.context": "$metadata",
			"value": [
				{ "name": "Products", "kind": "EntitySet", "url": "Products" }
			]
		});
	}

	// Plain OData collection (not metadata): tells the client which of Product's generic
	// Attr1..9 / Param1..9 slots are currently in use, their business labels, and - for
	// parameters - their control type. Backed by a config file so it can be changed
	// without touching $metadata or the frontend.
	if (sPath === "/FieldConfigs") {
		const aFieldConfigs = JSON.parse(fs.readFileSync(FIELD_CONFIG_PATH, "utf-8"));
		const oBody = {
			"@odata.context": "$metadata#FieldConfigs",
			"value": aFieldConfigs
		};
		if (oQuery.$count === "true") {
			oBody["@odata.count"] = aFieldConfigs.length;
		}
		return jsonResponse(200, oBody);
	}

	const aProducts = loadProducts();

	if (sPath === "/Products/$count") {
		let aResult = aProducts;
		if (oQuery.$filter) {
			aResult = aResult.filter((oEntity) => evaluateFilter(oQuery.$filter, oEntity));
		}
		const sBody = String(aResult.length);
		return { status: 200, headers: { "Content-Type": "text/plain;charset=utf-8", "OData-Version": "4.0" }, body: sBody };
	}

	const oKeyMatch = /^\/Products\('([^']+)'\)$/.exec(sPath);
	if (oKeyMatch) {
		const oEntity = aProducts.find((o) => o.ProductID === oKeyMatch[1]);
		if (!oEntity) {
			return jsonResponse(404, { error: { code: null, message: "Not found" } });
		}
		return jsonResponse(200, Object.assign({ "@odata.context": "$metadata#Products/$entity" }, oEntity));
	}

	if (sPath === "/Products") {
		let aResult = aProducts;

		if (oQuery.$filter) {
			aResult = aResult.filter((oEntity) => evaluateFilter(oQuery.$filter, oEntity));
		}

		const iCount = aResult.length;

		if (oQuery.$orderby) {
			aResult = applyOrderBy(aResult, oQuery.$orderby);
		}

		const iSkip = parseInt(oQuery.$skip, 10) || 0;
		const iTop = oQuery.$top !== undefined ? parseInt(oQuery.$top, 10) : aResult.length;
		aResult = aResult.slice(iSkip, iSkip + iTop);

		const oBody = {
			"@odata.context": "$metadata#Products",
			"value": aResult
		};
		if (oQuery.$count === "true") {
			oBody["@odata.count"] = iCount;
		}
		return jsonResponse(200, oBody);
	}

	return { status: 404, headers: {}, body: "" };
}

// Parses an OData V4 multipart/mixed $batch request body into individual
// { method, url, contentId } sub-requests.
function parseBatchRequest(sBody, sBoundary) {
	const aParts = sBody.split("--" + sBoundary).filter((sPart) => {
		const sTrimmed = sPart.trim();
		return sTrimmed && sTrimmed !== "--";
	});

	return aParts.map((sPart) => {
		const oRequestLineMatch = /^(GET|POST|PUT|PATCH|DELETE)\s+(\S+)\s+HTTP\/1\.1/im.exec(sPart);
		const oContentIdMatch = /^Content-ID:\s*(\S+)/im.exec(sPart);

		// The sub-request's own headers/body follow its request line, separated from it
		// (and from each other) by a blank line - same shape as a top-level HTTP message.
		let oJsonBody = null;
		if (oRequestLineMatch) {
			const sAfterRequestLine = sPart.slice(oRequestLineMatch.index + oRequestLineMatch[0].length);
			const oBodyMatch = /\r?\n\r?\n([\s\S]*)/.exec(sAfterRequestLine);
			const sRawBody = oBodyMatch ? oBodyMatch[1].trim() : "";
			if (sRawBody) {
				try {
					oJsonBody = JSON.parse(sRawBody);
				} catch (e) {
					oJsonBody = null;
				}
			}
		}

		return {
			method: oRequestLineMatch ? oRequestLineMatch[1] : "GET",
			url: oRequestLineMatch ? oRequestLineMatch[2] : "/",
			contentId: oContentIdMatch ? oContentIdMatch[1] : null,
			body: oJsonBody
		};
	});
}

function buildBatchResponse(aSubResponses) {
	const sBoundary = "resp_" + crypto.randomBytes(16).toString("hex");
	const aParts = aSubResponses.map((oSub) => {
		const oResp = oSub.response;
		const aHeaderLines = Object.keys(oResp.headers).map((sKey) => sKey + ": " + oResp.headers[sKey]);
		return [
			"--" + sBoundary,
			"Content-Type: application/http",
			"Content-Transfer-Encoding: binary",
			oSub.contentId ? "Content-ID: " + oSub.contentId : null,
			"",
			"HTTP/1.1 " + oResp.status + " " + (oResp.status === 200 ? "OK" : "Error"),
			...aHeaderLines,
			"",
			oResp.body
		].filter((v) => v !== null).join("\r\n");
	});

	const sBody = aParts.join("\r\n") + "\r\n--" + sBoundary + "--";

	return {
		status: 200,
		headers: { "Content-Type": "multipart/mixed;boundary=" + sBoundary, "OData-Version": "4.0" },
		body: sBody
	};
}

function readRequestBody(req) {
	return new Promise((resolve, reject) => {
		let sBody = "";
		req.on("data", (chunk) => {
			sBody += chunk;
		});
		req.on("end", () => resolve(sBody));
		req.on("error", reject);
	});
}

function writeResponse(res, oResult) {
	const sBody = oResult.body || "";
	const oHeaders = Object.assign({}, oResult.headers, { "Content-Length": Buffer.byteLength(sBody) });
	res.writeHead(oResult.status, oHeaders);
	res.end(sBody);
}

module.exports = function () {
	return function mockServerV4(req, res, next) {
		const sPath = url.parse(req.url).pathname;

		if (req.method === "POST" && sPath === "/$batch") {
			readRequestBody(req).then((sBody) => {
				const sContentType = req.headers["content-type"] || "";
				const oBoundaryMatch = /boundary=([^;]+)/i.exec(sContentType);
				if (!oBoundaryMatch) {
					writeResponse(res, { status: 400, headers: {}, body: "Missing batch boundary" });
					return;
				}
				const aSubRequests = parseBatchRequest(sBody, oBoundaryMatch[1].trim());
				const aSubResponses = aSubRequests.map((oSubReq) => ({
					contentId: oSubReq.contentId,
					response: handleODataRequest(oSubReq.method, oSubReq.url, oSubReq.body)
				}));
				writeResponse(res, buildBatchResponse(aSubResponses));
			}).catch(() => {
				writeResponse(res, { status: 500, headers: {}, body: "" });
			});
			return;
		}

		if (req.method === "PATCH") {
			readRequestBody(req).then((sBody) => {
				let oBody = null;
				try {
					oBody = sBody ? JSON.parse(sBody) : null;
				} catch (e) {
					oBody = null;
				}
				writeResponse(res, handleODataRequest(req.method, req.url, oBody));
			}).catch(() => {
				writeResponse(res, { status: 500, headers: {}, body: "" });
			});
			return;
		}

		if (req.method !== "GET" && req.method !== "HEAD") {
			next();
			return;
		}

		const oResult = handleODataRequest(req.method, req.url);
		if (oResult.status === 404 && oResult.headers && !Object.keys(oResult.headers).length && !oResult.body) {
			next();
			return;
		}
		writeResponse(res, oResult);
	};
};
