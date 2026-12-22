import { useEffect, useState } from "react";
import { useRouter } from "next/router";
import * as XLSX from "xlsx";
import { FaArrowAltCircleLeft } from "react-icons/fa";
import { toast } from "react-toastify";
import {
  getCurrentUserApi,
  getParticularPurchaseRequest,
  updatePurchaseRequestPoDetails,
} from "../../../lib/api";

const PO_ACTIONS = [
  "PO Released",
  "Material/Service Recieved and Closed",
];
const PO_STATUSES = [
  { value: "Open", label: "PR Closed" },
  { value: "Close", label: "PO Closed" },
];
const PR_STATUSES = {
  1: "Draft",
  2: "Rejected",
  3: "In Process",
  4: "PO Released",
  5: "Material Received",
  6: "Payment Received",
  7: "Closed Successfully",
};
const APPROVAL_STATUSES = {
  1: "Not Initiated",
  2: "Pending for Approval",
  3: "Approved",
  4: "Not Approved",
};

function showErrorToast(errors) {
  const messages = errors.filter(Boolean);
  if (!messages.length) return;

  const content =
    messages.length === 1 ? (
      messages[0]
    ) : (
      <ul className="max-h-60 list-inside list-disc space-y-1 overflow-y-auto">
        {messages.map((message, index) => (
          <li key={`${index}-${message}`}>{message}</li>
        ))}
      </ul>
    );
  toast.error(content, { autoClose: 10000 });
}

const EXPORT_HEADERS = [
  "Line Item",
  "Item Type",
  "Plant Code",
  "Location",
  "Material Detail",
  "MC/PH/CC/SO",
  "Material Description",
  "UOM",
  "Quantity",
  "Unit Price",
  "Total Expected Value",
  "Expected Date of Delivery",
  "Remarks",
  "PO No.",
  "PO Creation Date",
  "PO Released Date",
  "Material Del. Date",
  "PO Action",
  "Status",
];

function inputDate(value) {
  return value ? String(value).split("T")[0].slice(0, 10) : "";
}

function lineStatus(value) {
  if (value === "PR Closed") return "Open";
  if (value === "PO Closed") return "Close";
  return value === "Open" || value === "Close" ? value : "";
}

function displayStatus(value) {
  return PO_STATUSES.find((status) => status.value === value)?.label || "";
}

function normalizeSequence(value) {
  const sequence = String(value ?? "").trim();
  return /^\d+\.0+$/.test(sequence) ? sequence.replace(/\.0+$/, "") : sequence;
}

function normalizeHeader(value) {
  return String(value ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
}

function dateFromExcel(value) {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return [
      value.getFullYear(),
      String(value.getMonth() + 1).padStart(2, "0"),
      String(value.getDate()).padStart(2, "0"),
    ].join("-");
  }

  if (typeof value === "number") {
    const parsed = XLSX.SSF.parse_date_code(value);
    if (parsed?.y && parsed?.m && parsed?.d) {
      return [
        parsed.y,
        String(parsed.m).padStart(2, "0"),
        String(parsed.d).padStart(2, "0"),
      ].join("-");
    }
    throw new Error("An imported date value is invalid.");
  }

  const dateValue = String(value ?? "").trim();
  if (!dateValue) return "";
  if (/^\d{4}-\d{2}-\d{2}$/.test(dateValue)) return dateValue;

  const parsed = new Date(dateValue);
  if (Number.isNaN(parsed.getTime())) {
    throw new Error(`Invalid date: ${dateValue}`);
  }
  return [
    parsed.getFullYear(),
    String(parsed.getMonth() + 1).padStart(2, "0"),
    String(parsed.getDate()).padStart(2, "0"),
  ].join("-");
}

  function todayInputDate() {
  return inputDate(new Date().toISOString());
}

function toEditableLine(line, index) {
  const today = todayInputDate();
  return {
    ...line,
    line_item: line.line_item || (index + 1) * 10,
    po_no: line.po_no || "",
    po_creation_date: inputDate(line.po_creation_date) || today,
    po_rls_date: inputDate(line.po_rls_date),
    po_exp_date: inputDate(line.po_exp_date),
    po_action: line.po_action || "",
    po_status: lineStatus(line.po_status),
  };
}

function validatePoLines(lines) {
  const errors = [];
  lines.forEach((line) => {
    const hasPoNumber = Boolean(line.po_no.trim());
    const hasDeliveryDate = Boolean(line.po_exp_date);
    if (hasPoNumber !== hasDeliveryDate) {
      errors.push(
        `Line ${line.line_item}: PO Number and Material Delivery Date must both be provided or both be empty.`,
      );
    }
    if (line.po_action && !PO_ACTIONS.includes(line.po_action)) {
      errors.push(`Line ${line.line_item}: Select a valid PO Action.`);
    }
    if (
      line.po_status &&
      !PO_STATUSES.some((status) => status.value === line.po_status)
    ) {
      errors.push(`Line ${line.line_item}: Select a valid Status.`);
    }
  });
  return errors;
}

export default function EditPurchaseRequestPoDetails() {
  const router = useRouter();
  const { id } = router.query;
  const requestId = Array.isArray(id) ? id[0] : id;
  const [request, setRequest] = useState(null);
  const [detailLabels, setDetailLabels] = useState({});
  const [lines, setLines] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  useEffect(() => {
    if (!router.isReady || !requestId) return undefined;

    let active = true;
    setIsLoading(true);
    setError("");

    Promise.all([getCurrentUserApi(), getParticularPurchaseRequest(requestId)])
      .then(([userResponse, detailResponse]) => {
        if (userResponse.status < 200 || userResponse.status >= 300) {
          throw new Error(
            userResponse.data?.detail || "Unable to load the current user.",
          );
        }
        if (detailResponse.status < 200 || detailResponse.status >= 300) {
          throw new Error(
            detailResponse.data?.detail ||
              "Unable to load this purchase request.",
          );
        }

        const pr = detailResponse.data?.newData2;
        const detailLines = detailResponse.data?.query_line;
        if (!pr || !Array.isArray(detailLines)) {
          throw new Error("The purchase request details response is invalid.");
        }
        if (
          Number(userResponse.data?.user_role) !== 2 ||
          Number(userResponse.data?.id) !== Number(pr.pr_buyer)
        ) {
          throw new Error("Only the assigned buyer can edit PO details.");
        }
        if (
          Number(pr.approval_status_id) !== 3 ||
          Number(pr.pr_status_id) === 7 ||
          Number(pr.df) !== 0
        ) {
          throw new Error("PO details cannot be edited for this PR status.");
        }

        if (active) {
          setRequest(pr);
          setDetailLabels(detailResponse.data.labels || {});
          setLines(detailLines.map(toEditableLine));
        }
      })
      .catch((requestError) => {
        if (active) {
          const errorMessage =
            requestError?.message || "Unable to load PO details.";
          setError(errorMessage);
          showErrorToast([errorMessage]);
        }
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });

    return () => {
      active = false;
    };
  }, [router.isReady, requestId]);

  function updateLine(lineId, field, value) {
    setLines((currentLines) =>
      currentLines.map((line) =>
        line.pur_req_line_id === lineId ? { ...line, [field]: value } : line,
      ),
    );
    setMessage("");
  }

  function exportExcel() {
    const worksheet = XLSX.utils.aoa_to_sheet([
      EXPORT_HEADERS,
      ...lines.map((line) => [
        line.line_item,
        line.item_type || "",
        line.plant_code || "",
        line.location || "",
        line.mat_detail || "",
        line.part_no || "",
        line.cm_mat_id || "",
        line.uom_name || "",
        line.item_quan ?? "",
        line.item_unitp ?? "",
        line.item_row_total ?? "",
        inputDate(line.exp_deliv),
        line.item_remarks || "",
        line.po_no,
        line.po_creation_date,
        line.po_rls_date,
        line.po_exp_date,
        line.po_action,
        displayStatus(line.po_status),
      ]),
    ]);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, "PO Details");
    XLSX.writeFile(
      workbook,
      `PR-${request?.prno || requestId}-PO-details.xlsx`,
    );
  }


  async function importExcel(event) {
    const file = event.target.files?.[0];
    if (!file) return;

    setMessage("");
    try {
      const workbook = XLSX.read(await file.arrayBuffer(), {
        type: "array",
        cellDates: true,
      });
      const sheetName = workbook.SheetNames[0];
      if (!sheetName) throw new Error("The workbook has no worksheets.");

      const rows = XLSX.utils.sheet_to_json(workbook.Sheets[sheetName], {
        defval: "",
      });
      if (!rows.length) throw new Error("No data found in the selected file.");

      const workingLines = lines.map((line) => ({ ...line }));
      const bySequence = new Map(
        workingLines.map((line, index) => [
          normalizeSequence(line.line_item),
          index,
        ]),
      );
      const errors = [];
      let updatedCount = 0;

      rows.forEach((row, rowIndex) => {
        const headers = Object.keys(row);
        const sequenceHeader = headers.find((header) =>
          ["lineitem", "srno", "sno", "sequence"].includes(
            normalizeHeader(header),
          ),
        );
        const suppliedSequence = sequenceHeader
          ? normalizeSequence(row[sequenceHeader])
          : "";
        const lineIndex =
          suppliedSequence && bySequence.has(suppliedSequence)
            ? bySequence.get(suppliedSequence)
            : !suppliedSequence && rowIndex < workingLines.length
              ? rowIndex
              : -1;

        if (lineIndex < 0) {
          errors.push(
            `Row ${rowIndex + 2}: Line Item ${suppliedSequence || "(missing)"} was not found.`,
          );
          return;
        }

        const importedLine = { ...workingLines[lineIndex] };
        let changed = false;
        headers.forEach((header) => {
          const normalized = normalizeHeader(header);
          const value = row[header];
          if (value === null || value === undefined || String(value).trim() === "") {
            return;
          }

          try {
            if (["pono", "ponumber", "po"].includes(normalized)) {
              importedLine.po_no = String(value).trim();
              changed = true;
            } else if (["pocreationdate", "pocreationdt"].includes(normalized)) {
              importedLine.po_creation_date = dateFromExcel(value);
              changed = true;
            } else if (
              ["poreleaseddate", "poreleasedate", "releasedate", "porlsdate"].includes(
                normalized,
              )
            ) {
              importedLine.po_rls_date = dateFromExcel(value);
              changed = true;
            } else if (
              [
                "materialdeldate",
                "materialdeliverydate",
                "deliverydate",
                "poexpdate",
              ].includes(normalized)
            ) {
              importedLine.po_exp_date = dateFromExcel(value);
              changed = true;
            } else if (["poaction", "action"].includes(normalized)) {
              const action = String(value).trim();
              if (!PO_ACTIONS.includes(action)) {
                throw new Error(`Invalid PO Action "${action}".`);
              }
              importedLine.po_action = action;
              changed = true;
            } else if (["status", "postatus", "prstatus"].includes(normalized)) {
              const status = String(value).trim();
              const mappedStatus =
                status === "PR Closed"
                  ? "Open"
                  : status === "PO Closed"
                    ? "Close"
                    : status;
              if (!PO_STATUSES.some((option) => option.value === mappedStatus)) {
                throw new Error(`Invalid Status "${status}".`);
              }
              importedLine.po_status = mappedStatus;
              changed = true;
            }
          } catch (importError) {
            errors.push(
              `Row ${rowIndex + 2}, ${header}: ${importError.message}`,
            );
          }
        });

        if (changed) {
          workingLines[lineIndex] = importedLine;
          updatedCount += 1;
        }
      });

      errors.push(...validatePoLines(workingLines));
      if (errors.length) {
        showErrorToast(errors);
        return;
      }
      if (!updatedCount) {
        throw new Error("No PO detail columns were found in the file.");
      }

      setLines(workingLines);
      setMessage(`Imported PO details for ${updatedCount} line item(s).`);
    } catch (importError) {
      showErrorToast([
        importError?.message || "Unable to import this workbook.",
      ]);
    } finally {
      event.target.value = "";
    }
  }

  async function savePoDetails(event) {
    event.preventDefault();
    setMessage("");
    const errors = validatePoLines(lines);
    if (errors.length) {
      showErrorToast(errors);
      return;
    }

    setIsSaving(true);
    try {
      const response = await updatePurchaseRequestPoDetails(
        requestId,
        lines.map((line) => ({
          line_id: line.pur_req_line_id,
          po_no: line.po_no.trim() || null,
          po_creation_date: line.po_creation_date || null,
          po_rls_date: line.po_rls_date || null,
          po_exp_date: line.po_exp_date || null,
          po_action: line.po_action || null,
          po_status: line.po_status || null,
        })),
      );
      if (response.status < 200 || response.status >= 300) {
        throw new Error(
          response.data?.detail ||
            response.data?.message ||
            "Unable to save PO details.",
        );
      }
      toast.success(response.data?.message || "PO details saved successfully.");
      router.push("/all-pr");
    } catch (saveError) {
      showErrorToast([
        saveError?.message || "Unable to save PO details.",
      ]);
    } finally {
      setIsSaving(false);
    }
  }

  function goToDetails() {
    router.push(`/pr-details/${encodeURIComponent(requestId)}`);
  }

  if (isLoading) {
    return (
      <div className="p-10 text-center text-slate-700" role="status">
        Loading PO details...
      </div>
    );
  }

  if (error || !request) {
    return (
      <main className="mx-auto max-w-5xl p-6">
        <button
          type="button"
          onClick={goToDetails}
          className="mb-4 rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-700 hover:bg-slate-50"
        >
          Back to PR details
        </button>
        <p className="rounded-md border border-red-200 bg-red-50 p-4 text-red-800" role="alert">
          {error || "Purchase request not found."}
        </p>
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-[1600px] p-4 sm:p-6">
      <div className="mb-6 flex items-center gap-4">
        <button
          type="button"
          onClick={goToDetails}
          aria-label="Back to PR details"
          className="rounded-full p-2 text-gray-900 hover:bg-slate-200"
        >
          <FaArrowAltCircleLeft className="h-5 w-5" />
        </button>
        <div>
          <h1 className="text-xl font-semibold text-slate-900 sm:text-2xl">
            Modify PO Details
          </h1>
          <p className="text-sm text-slate-600">
            Purchase Request {request.prno}
          </p>
        </div>
      </div>

      {message && (
        <p className="mb-4 rounded-md border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800" role="status">
          {message}
        </p>
      )}
      <section className="mb-6 rounded-lg border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
        <h2 className="mb-4 border-b border-slate-200 pb-3 text-lg font-semibold text-slate-800">
          Purchase Request
        </h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {[
            ["PR No.", request.prno],
            ["PR Date", request.pr_date],
            ["Total Value", request.pr_total],
            ["Requestor", detailLabels.requester],
            ["Approver", detailLabels.approver],
            ["Buyer", detailLabels.buyer],
            ["Group Field", detailLabels.group_field],
            ["Sub Group Field", detailLabels.sub_group_field],
            ["Function", detailLabels.function],
            [
              "Approval Status",
              detailLabels.approval_status ||
                APPROVAL_STATUSES[request.approval_status_id],
            ],
            [
              "PR Status",
              detailLabels.pr_status || PR_STATUSES[request.pr_status_id],
            ],
            ["Created By", detailLabels.created_by],
            ["Created At", request.created_at],
            ["Updated By", detailLabels.updated_by],
            ["Last Updated", request.updated_at],
          ].map(([label, value]) => (
            <div key={label}>
              <label className="mb-1 block text-sm font-medium text-slate-700">
                {label}
              </label>
              <div className="rounded-md border border-slate-200 bg-slate-100 px-3 py-2 text-sm text-slate-900">
                {value ?? "NA"}
              </div>
            </div>
          ))}
        </div>
      </section>

      <form onSubmit={savePoDetails}>
        <section className="rounded-lg border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-3">
            <h2 className="text-lg font-semibold text-slate-800">Item Details</h2>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={exportExcel}
                className="rounded-md bg-emerald-700 px-3 py-2 text-sm font-semibold text-white hover:bg-emerald-800"
              >
                Export to Excel
              </button>
              <label className="cursor-pointer rounded-md bg-blue-700 px-3 py-2 text-sm font-semibold text-white hover:bg-blue-800">
                Import PO Details
                <input
                  type="file"
                  accept=".xls,.xlsx"
                  onChange={importExcel}
                  className="sr-only"
                />
              </label>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="min-w-[2200px] border-collapse text-left text-sm">
              <thead>
                <tr className="bg-slate-100 text-slate-700">
                  {EXPORT_HEADERS.map((heading) => (
                    <th key={heading} className="whitespace-nowrap border border-slate-200 px-3 py-2 font-semibold">
                      {heading}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {lines.map((line) => (
                  <tr key={line.pur_req_line_id} className="odd:bg-white even:bg-slate-50">
                    {[
                      line.line_item,
                      line.item_type,
                      line.plant_code || line.cm_plnt_id,
                      line.location,
                      line.mat_detail,
                      line.part_no,
                      line.cm_mat_id,
                      line.uom_name || line.cm_uom_id,
                      line.item_quan,
                      line.item_unitp,
                      line.item_row_total,
                      inputDate(line.exp_deliv),
                      line.item_remarks,
                    ].map((value, index) => (
                      <td key={index} className="whitespace-nowrap border border-slate-200 px-3 py-2 text-slate-700">
                        {value ?? ""}
                      </td>
                    ))}
                    <td className="border border-slate-200 p-1">
                      <input
                        aria-label={`PO number for line ${line.line_item}`}
                        value={line.po_no}
                        onChange={(event) =>
                          updateLine(line.pur_req_line_id, "po_no", event.target.value)
                        }
                        maxLength={250}
                        className="w-36 rounded border border-slate-300 px-2 py-1"
                      />
                    </td>
                    {[
                      ["po_creation_date", "PO creation date"],
                      ["po_rls_date", "PO released date"],
                      ["po_exp_date", "Material delivery date"],
                    ].map(([field, label]) => (
                      <td key={field} className="border border-slate-200 p-1">
                        <input
                          type="date"
                          aria-label={`${label} for line ${line.line_item}`}
                          value={line[field]}
                          onChange={(event) =>
                            updateLine(line.pur_req_line_id, field, event.target.value)
                          }
                          defaultValue={Date.now()}
                          className="rounded border border-slate-300 px-2 py-1"
                        />
                      </td>
                    ))}
                    <td className="border border-slate-200 p-1">
                      <select
                        aria-label={`PO action for line ${line.line_item}`}
                        value={line.po_action}
                        onChange={(event) =>
                          updateLine(line.pur_req_line_id, "po_action", event.target.value)
                        }
                        className="rounded border border-slate-300 px-2 py-1"
                      >
                        <option value="">Select</option>
                        {PO_ACTIONS.map((action) => (
                          <option key={action} value={action}>{action}</option>
                        ))}
                      </select>
                    </td>
                    <td className="border border-slate-200 p-1">
                      <select
                        aria-label={`Status for line ${line.line_item}`}
                        value={line.po_status}
                        onChange={(event) =>
                          updateLine(line.pur_req_line_id, "po_status", event.target.value)
                        }
                        className="rounded border border-slate-300 px-2 py-1"
                      >
                        <option value="">Select</option>
                        {PO_STATUSES.map((status) => (
                          <option key={status.value} value={status.value}>
                            {status.label}
                          </option>
                        ))}
                      </select>
                    </td>
                  </tr>
                ))}
                {!lines.length && (
                  <tr>
                    <td colSpan={EXPORT_HEADERS.length} className="border border-slate-200 px-3 py-8 text-center text-slate-600">
                      No line items found.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <p className="mt-3 text-xs text-slate-600">
            PO Number and Material Delivery Date must be provided together.
          </p>
        </section>

        <div className="mt-5 flex flex-wrap gap-3">
          <button
            type="submit"
            disabled={isSaving || !lines.length}
            className="rounded-md bg-blue-700 px-5 py-2 text-sm font-semibold text-white hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {isSaving ? "Saving..." : "Save PO Details"}
          </button>
          <button
            type="button"
            onClick={goToDetails}
            className="rounded-md border border-slate-300 px-5 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
          >
            Cancel
          </button>
        </div>
      </form>
    </main>
  );
}
