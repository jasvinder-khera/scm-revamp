import { useEffect, useState } from "react";
import { useRouter } from "next/router";
import {
  getBuyerOptions,
  getCurrentUserApi,
  getParticularPurchaseRequest,
  updatePurchaseRequestBuyer,
  updatePurchaseRequestStatus,
} from "../../lib/api";
import { BackwardIcon } from "@heroicons/react/24/solid";
import { GiBottomRight3dArrow } from "react-icons/gi";
import { FaAngleLeft, FaArrowAltCircleLeft } from "react-icons/fa";

const APPROVAL_STATUS = {
  1: "Not Initiated",
  2: "Pending for Approval",
  3: "Approved",
  4: "Not Approved",
};

const PR_STATUS = {
  1: "Draft",
  2: "Rejected",
  3: "In Process",
  4: "PO Released",
  5: "Material Received",
  6: "Payment Received",
  7: "Closed Successfully",
};

const PRIORITY = {
  1: "Low",
  2: "Medium",
  3: "High",
};

function displayValue(value, fallback = "NA") {
  return value === null || value === undefined || value === ""
    ? fallback
    : String(value);
}

function displayDate(value) {
  if (!value) return "NA";
  return String(value).replace("T", " ").slice(0, 19);
}

function displayStatus(statuses, value) {
  return statuses[value] || displayValue(value);
}

function displayUser(userId) {
  return userId === null || userId === undefined || userId === ""
    ? "NA"
    : `User #${userId}`;
}

function InfoField({ label, value }) {
  return (
    <div className="min-w-0">
      <label className="mb-1 block text-sm font-medium text-slate-700">
        {label}
      </label>
      <div className="min-h-10 rounded-md border border-slate-200 bg-slate-100 px-3 py-2 text-sm text-slate-900">
        {displayValue(value)}
      </div>
    </div>
  );
}

function Section({ title, children }) {
  return (
    <section className="mb-6 rounded-lg border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
      <h2 className="mb-4 border-b border-slate-200 pb-3 text-lg font-semibold text-slate-800">
        {title}
      </h2>
      {children}
    </section>
  );
}

function DetailGrid({ children }) {
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {children}
    </div>
  );
}

function AttachmentList({ items }) {
  if (!items.length) {
    return <p className="text-sm text-slate-600">No document attached.</p>;
  }

  return (
    <ol className="list-inside list-decimal space-y-1 text-sm text-slate-700">
      {items.map((item, index) => (
        <li key={`${item.name}-${index}`} className="break-all">
          {item.name}
        </li>
      ))}
    </ol>
  );
}

function getAttachmentName(name) {
  return String(name).split(/[\\/]/).pop();
}

export default function PurchaseRequestDetails() {
  const router = useRouter();
  const { id } = router.query;
  const requestId = Array.isArray(id) ? id[0] : id;

  const [currentUser, setCurrentUser] = useState(null);
  const [details, setDetails] = useState(null);
  const [activeTab, setActiveTab] = useState("general");
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState("");
  const [actionNotice, setActionNotice] = useState("");
  const [buyerOptions, setBuyerOptions] = useState([]);
  const [buyerOptionsError, setBuyerOptionsError] = useState("");
  const [buyerOptionsLoading, setBuyerOptionsLoading] = useState(false);
  const [selectedBuyerId, setSelectedBuyerId] = useState("");
  const [isUpdatingBuyer, setIsUpdatingBuyer] = useState(false);
  const [approverAction, setApproverAction] = useState("");
  const [approverRemarks, setApproverRemarks] = useState("");
  const [buyerRemarks, setBuyerRemarks] = useState("");
  const [buyerStatusId, setBuyerStatusId] = useState("");
  const [isUpdatingStatus, setIsUpdatingStatus] = useState(false);

  useEffect(() => {
    if (!router.isReady || !requestId) return undefined;

    let active = true;
    setIsLoading(true);
    setError("");

    Promise.all([getCurrentUserApi(), getParticularPurchaseRequest(requestId)])
      .then(([userResponse, detailResponse]) => {
        if (
          userResponse.status < 200 ||
          userResponse.status >= 300
        ) {
          throw new Error(
            userResponse.data?.detail ||
              userResponse.data?.message ||
              "Unable to load the current user.",
          );
        }
        if (
          detailResponse.status < 200 ||
          detailResponse.status >= 300
        ) {
          throw new Error(
            detailResponse.data?.detail ||
              detailResponse.data?.message ||
              "Unable to load this purchase request.",
          );
        }

        const responseData = detailResponse.data;
        if (
          !responseData?.newData2 ||
          !Array.isArray(responseData?.query_line) ||
          !Array.isArray(responseData?.newattachment)
        ) {
          throw new Error("The purchase request details response is invalid.");
        }

        if (active) {
          setCurrentUser(userResponse.data);
          setDetails(responseData);
          setSelectedBuyerId(
            responseData.newData2.pr_buyer == null
              ? ""
              : String(responseData.newData2.pr_buyer),
          );
        }
      })
      .catch((requestError) => {
        if (active) {
          setError(
            requestError?.message || "Unable to load purchase request details.",
          );
        }
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });

    return () => {
      active = false;
    };
  }, [router.isReady, requestId]);

  useEffect(() => {
    if (Number(currentUser?.user_role) !== 2) return undefined;

    let active = true;
    setBuyerOptionsLoading(true);
    setBuyerOptionsError("");

    getBuyerOptions()
      .then((response) => {
        if (response.status < 200 || response.status >= 300) {
          throw new Error(
            response.data?.detail || "Unable to load the buyer list.",
          );
        }
        if (!Array.isArray(response.data?.data)) {
          throw new Error("The buyer list response is invalid.");
        }
        if (active) setBuyerOptions(response.data.data);
      })
      .catch((requestError) => {
        if (active) {
          setBuyerOptionsError(
            requestError?.message || "Unable to load the buyer list.",
          );
        }
      })
      .finally(() => {
        if (active) setBuyerOptionsLoading(false);
      });

    return () => {
      active = false;
    };
  }, [currentUser]);

  const request = details?.newData2;
  const lines = details?.query_line || [];
  const approvalStatus = request?.approval_status_id;
  const prStatus = request?.pr_status_id;
  const userRole = Number(currentUser?.user_role);
  const userId = Number(currentUser?.id);
  const isRequester = userId === Number(request?.id);
  const isBuyer = userRole === 2;
  const canReassignBuyer = isBuyer && userId === Number(request?.pr_buyer);
  const isApprover = userRole === 1;
  const hasZeroTotal =
    request?.pr_total === null ||
    request?.pr_total === undefined ||
    request?.pr_total === "" ||
    Number(request?.pr_total) === 0;
  const canSubmitForApproval =
    userRole === 0 &&
    isRequester &&
    Number(approvalStatus) === 1 &&
    Number(prStatus) === 1 &&
    !hasZeroTotal &&
    lines.length > 0 &&
    Number(request?.df) === 0;
  const canApproveRequest =
    isApprover &&
    userId === Number(request?.pr_approver_id) &&
    Number(approvalStatus) === 2 &&
    Number(prStatus) === 1 &&
    Number(request?.df) === 0;
  const canUpdateBuyerStatus =
    canReassignBuyer &&
    userId !== 451 &&
    userId !== 641 &&
    Number(approvalStatus) === 3 &&
    [1, 3, 4, 5, 6].includes(Number(prStatus));
  const showActionTab =
    canSubmitForApproval ||
    (canReassignBuyer && userId !== 451 && userId !== 641) ||
    canApproveRequest ||
    canUpdateBuyerStatus;

  const attachmentItems = [
    ...(request?.attch_doc
      ? [{ name: getAttachmentName(request.attch_doc) }]
      : []),
    ...(details?.newattachment || []).map((attachment) => ({
      name: attachment.name,
    })),
  ].filter(
    (attachment, index, all) =>
      attachment.name &&
      all.findIndex((item) => item.name === attachment.name) === index,
  );

  function showPendingAction(actionName) {
    setActionNotice(
      `${actionName} is not connected yet. Its API will be added separately.`,
    );
  }

  async function handleBuyerReassignment(event) {
    event.preventDefault();
    const buyerId = Number(selectedBuyerId);
    if (!Number.isInteger(buyerId) || buyerId <= 0) {
      setActionNotice("Select a buyer before submitting.");
      return;
    }

    setIsUpdatingBuyer(true);
    setActionNotice("");
    try {
      const response = await updatePurchaseRequestBuyer(requestId, buyerId);
      if (response.status < 200 || response.status >= 300) {
        throw new Error(
          response.data?.detail ||
            response.data?.message ||
            "Unable to update the PR buyer.",
        );
      }

      const buyerName =
        response.data?.data?.buyer_name ||
        buyerOptions.find((buyer) => Number(buyer.id) === buyerId)?.name ||
        displayUser(buyerId);
      setDetails((currentDetails) => ({
        ...currentDetails,
        newData2: { ...currentDetails.newData2, pr_buyer: buyerId },
        labels: { ...currentDetails.labels, buyer: buyerName },
      }));
      setSelectedBuyerId(String(buyerId));
      setActionNotice("Buyer updated successfully.");
      setActiveTab("general");
    } catch (requestError) {
      setActionNotice(
        requestError?.message || "Unable to update the PR buyer.",
      );
    } finally {
      setIsUpdatingBuyer(false);
    }
  }

  async function submitStatusUpdate(action, fields = {}) {
    setIsUpdatingStatus(true);
    setActionNotice("");
    let updateCommitted = false;
    try {
      const response = await updatePurchaseRequestStatus(requestId, {
        action,
        ...fields,
      });
      if (response.status < 200 || response.status >= 300) {
        throw new Error(
          response.data?.detail ||
            response.data?.message ||
            "Unable to update the PR status.",
        );
      }

      updateCommitted = true;
      setActionNotice(response.data?.message || "PR status updated.");
      setActiveTab("general");
      const detailResponse = await getParticularPurchaseRequest(requestId);
      if (detailResponse.status < 200 || detailResponse.status >= 300) {
        throw new Error(
          detailResponse.data?.detail ||
            "The status was saved, but PR details could not be refreshed.",
        );
      }
      setDetails(detailResponse.data);
      setApproverAction("");
      setApproverRemarks("");
      setBuyerRemarks("");
      setBuyerStatusId("");
    } catch (requestError) {
      setActionNotice(
        updateCommitted
          ? `Status saved, but the latest details could not be loaded: ${requestError?.message || "refresh failed"}`
          : requestError?.message || "Unable to update the PR status.",
      );
    } finally {
      setIsUpdatingStatus(false);
    }
  }

  function handleGoBack() {
    if (window.history.length > 1) {
      router.back();
    } else {
      router.push("/all-pr");
    }
  }

  const tabs = [
    { id: "general", label: "General Info" },
    { id: "lines", label: "Line Items" },
    ...(showActionTab ? [{ id: "actions", label: "Action" }] : []),
    { id: "activity", label: "Activity" },
  ];

  if (isLoading) {
    return (
      <div className="mx-auto max-w-7xl p-6 text-slate-700" role="status">
        Loading purchase request details...
      </div>
    );
  }

  if (error) {
    return (
      <div className="mx-auto max-w-7xl p-6">
        <button
          type="button"
          onClick={handleGoBack}
          className="mb-4 rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-700 hover:bg-slate-50"
        >
          <FaArrowAltCircleLeft className="h-5 w-5"/>
        </button>
        <div className="rounded-md border border-red-200 bg-red-50 p-4 text-red-800" role="alert">
          {error}
        </div>
      </div>
    );
  }

  if (!request) return null;

  return (
    <div className="mx-auto max-w-[1600px] p-4 sm:p-6">
      <div className="mb-6 flex items-center gap-4">
        <button
          type="button"
          onClick={handleGoBack}
          aria-label="Go back"
          className="rounded-full p-2 text-4xl leading-none text-gray-900 hover:bg-slate-200"
        >
          <FaArrowAltCircleLeft className="h-5 w-5"/>
        </button>
        <h1 className="text-xl font-semibold text-slate-900 sm:text-2xl">
          Purchase Request Record Details
        </h1>
      </div>

      {userRole === 0 &&
        isRequester &&
        [1, 2].includes(Number(approvalStatus)) &&
        (hasZeroTotal || lines.length === 0) && (
        <div className="mb-5 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900" role="alert">
          This PR has a total amount of zero or no line items. Add at least one line item with a valid unit value before submitting it for approval.
        </div>
      )}

      <div className="overflow-x-auto border-b border-slate-200">
        <nav className="flex min-w-max gap-1" aria-label="Purchase request details">
          {tabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setActiveTab(tab.id);
                setActionNotice("");
              }}
              className={`rounded-t-md px-4 py-3 text-sm font-semibold ${
                activeTab === tab.id
                  ? "bg-slate-700 text-white"
                  : "bg-slate-100 text-slate-700 hover:bg-slate-200"
              }`}
              aria-current={activeTab === tab.id ? "page" : undefined}
            >
              {tab.label}
            </button>
          ))}
        </nav>
      </div>

      <div className="py-5">
        {activeTab === "general" && (
          <>
            <Section title="Basic Details">
              <DetailGrid>
                <InfoField label="PR No." value={request.prno} />
                <InfoField label="PR raised date" value={displayDate(request.pr_date)} />
                <InfoField
                  label="Group Field"
                  value={
                    details.labels?.group_field ||
                    (request.group_field_id == null
                      ? null
                      : `Group field #${request.group_field_id}`)
                  }
                />
                <InfoField
                  label="Sub Group Field"
                  value={
                    details.labels?.sub_group_field ||
                    (request.sub_group_field_id == null
                      ? null
                      : `Sub group #${request.sub_group_field_id}`)
                  }
                />
                <InfoField label="Total Value of PR" value={request.pr_total} />
                {request.group_field_id !== 4 &&
                  request.group_field_id !== 6 &&
                  Number(request.group_field_id) !== 4 &&
                  Number(request.group_field_id) !== 6 && (
                    <InfoField
                      label="Function"
                      value={
                        details.labels?.function ||
                        (request.functn == null
                          ? null
                          : `Function #${request.functn}`)
                      }
                    />
                  )}
              </DetailGrid>
            </Section>

            <Section title="Approvals">
              <DetailGrid>
                <InfoField
                  label="Requester"
                  value={details.labels?.requester || displayUser(request.id)}
                />
                <InfoField
                  label="Approver"
                  value={
                    details.labels?.approver ||
                    displayUser(request.pr_approver_id)
                  }
                />
                <InfoField
                  label="Buyer"
                  value={details.labels?.buyer || displayUser(request.pr_buyer)}
                />
                <InfoField
                  label="CC PR Ticket to User"
                  value={details.labels?.cc_user || displayUser(request.cc2)}
                />
                <InfoField
                  label="Approval Status"
                  value={
                    details.labels?.approval_status ||
                    displayStatus(APPROVAL_STATUS, approvalStatus)
                  }
                />
                <InfoField
                  label="PR Status"
                  value={
                    details.labels?.pr_status ||
                    displayStatus(PR_STATUS, prStatus)
                  }
                />
              </DetailGrid>
            </Section>

            <Section title="Other Details">
              <DetailGrid>
                <InfoField label="Delivery Address" value={request.deliv_adrc} />
                <InfoField label="Other Delivery Address" value={request.othr_adrc} />
                <InfoField
                  label="Priority"
                  value={PRIORITY[request.pr_priority] || request.pr_priority}
                />
                <InfoField label="Company Type" value={request.company_type} />
                <InfoField label="Affiliate Name / Back-charge" value={request.back_char} />
                <InfoField label="Purpose of Purchase" value={request.pr_purpose} />
                <InfoField label="PR Subject" value={request.pr_subject} />
                <InfoField label="Project Name / No." value={request.project_no} />
                <InfoField label="Customer PO Number" value={request.po_num} />
                <InfoField label="Is it for HIN own use?" value={request.hin_use} />
                <InfoField label="HIN Use Clarification" value={request.hin_use_clarify} />
                <InfoField label="Is it for resale?" value={request.resale} />
                <InfoField label="Customer Name" value={request.resale_cus_name} />
                <div className="sm:col-span-2 lg:col-span-3">
                  <InfoField
                    label="Remarks / Special Instructions"
                    value={request.pr_rem}
                  />
                </div>
              </DetailGrid>
              <div className="mt-5">
                <h3 className="mb-2 text-sm font-medium text-slate-700">
                  Attached document
                </h3>
                <AttachmentList items={attachmentItems} />
              </div>
            </Section>
          </>
        )}

        {activeTab === "lines" && (
          <Section title="Item Details">
            {lines.length ? (
              <div className="overflow-x-auto">
                <table className="min-w-[1800px] border-collapse text-left text-sm">
                  <thead>
                    <tr className="bg-slate-100 text-slate-700">
                      {[
                        "Line Item",
                        "Item Type",
                        "Plant ID",
                        "Material Detail",
                        "MC/PH/CC/SO",
                        "Material Description",
                        "UOM ID",
                        "Quantity",
                        "Unit Price",
                        "Total Expected Value",
                        "Expected Date of Delivery",
                        "Remarks",
                        "PO No.",
                        "PO Creation Date",
                        "PO Released Date",
                        "Material Delivery Date",
                        "PO Action",
                        "Status",
                      ].map((heading) => (
                        <th key={heading} className="whitespace-nowrap border border-slate-200 px-3 py-2 font-semibold">
                          {heading}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {lines.map((line, index) => (
                      <tr key={line.pur_req_line_id || index} className="odd:bg-white even:bg-slate-50">
                        {[
                          line.line_item,
                          line.item_type,
                          line.plant_code || line.cm_plnt_id,
                          line.mat_detail,
                          line.part_no,
                          line.cm_mat_id,
                          line.uom_name || line.cm_uom_id,
                          line.item_quan,
                          line.item_unitp,
                          line.item_row_total,
                          line.exp_deliv,
                          line.item_remarks,
                          line.po_no,
                          line.po_creation_date,
                          line.po_rls_date,
                          line.po_exp_date,
                          line.po_action,
                          line.po_status === "Open"
                            ? "PR Closed"
                            : line.po_status === "Close"
                              ? "PO Closed"
                              : line.po_status,
                        ].map((value, cellIndex) => (
                          <td key={cellIndex} className="max-w-sm border border-slate-200 px-3 py-2 text-slate-800">
                            {displayValue(value)}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="text-sm text-slate-600">No line items found.</p>
            )}
            <div className="mt-5 grid gap-5 sm:grid-cols-2">
              <InfoField label="Total Value of PR" value={request.pr_total} />
              <div>
                <h3 className="mb-2 text-sm font-medium text-slate-700">
                  Attached document
                </h3>
                <AttachmentList items={attachmentItems} />
              </div>
            </div>
          </Section>
        )}

        {activeTab === "actions" && showActionTab && (
          <Section title="Perform Action">
            {actionNotice && (
              <p className="mb-4 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900" role="status">
                {actionNotice}
              </p>
            )}

            {canReassignBuyer && (
              <form onSubmit={handleBuyerReassignment} className="mb-6">
                <h3 className="mb-3 text-base font-semibold text-slate-800">
                  Modify Buyer
                </h3>
                {buyerOptionsError && (
                  <p className="mb-3 text-sm text-red-700" role="alert">
                    {buyerOptionsError}
                  </p>
                )}
                <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
                  <label className="flex-1 text-sm font-medium text-slate-700">
                    Select buyer
                    <select
                      value={selectedBuyerId}
                      onChange={(event) => setSelectedBuyerId(event.target.value)}
                      className="mt-1 block w-full rounded-md border border-slate-300 px-3 py-2 font-normal"
                      disabled={buyerOptionsLoading || isUpdatingBuyer}
                    >
                      <option value="">
                        {buyerOptionsLoading ? "Loading buyers..." : "Select buyer"}
                      </option>
                      {buyerOptions.map((buyer) => (
                        <option key={buyer.id} value={buyer.id}>
                          {buyer.name || `User #${buyer.id}`}
                        </option>
                      ))}
                    </select>
                  </label>
                  <button
                    type="submit"
                    disabled={
                      isUpdatingBuyer ||
                      !selectedBuyerId ||
                      Number(selectedBuyerId) === Number(request.pr_buyer)
                    }
                    className="rounded-md bg-slate-700 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {isUpdatingBuyer ? "Updating..." : "Submit buyer change"}
                  </button>
                </div>
              </form>
            )}

            {canApproveRequest && (
              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  submitStatusUpdate(approverAction, { remarks: approverRemarks });
                }}
                className="mb-6"
              >
                <h3 className="mb-3 text-base font-semibold text-slate-800">
                  Approver Action
                </h3>
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="text-sm font-medium text-slate-700">
                    Select Action
                    <select
                      className="mt-1 block w-full rounded-md border border-slate-300 px-3 py-2 font-normal"
                      value={approverAction}
                      onChange={(event) => setApproverAction(event.target.value)}
                      required
                    >
                      <option value="" disabled>Select</option>
                      <option value="approve">Approve</option>
                      <option value="reject">Reject</option>
                    </select>
                  </label>
                  <label className="text-sm font-medium text-slate-700">
                    Approver remarks
                    <input
                      value={approverRemarks}
                      onChange={(event) => setApproverRemarks(event.target.value)}
                      maxLength={1000}
                      className="mt-1 block w-full rounded-md border border-slate-300 px-3 py-2 font-normal"
                    />
                  </label>
                </div>
                <button
                  type="submit"
                  disabled={isUpdatingStatus || !approverAction}
                  className="mt-4 rounded-md bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {isUpdatingStatus ? "Updating..." : "Submit decision"}
                </button>
              </form>
            )}

            {canUpdateBuyerStatus && Number(prStatus) === 1 && (
              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  submitStatusUpdate("accept", { remarks: buyerRemarks });
                }}
                className="mb-6"
              >
                <h3 className="mb-3 text-base font-semibold text-slate-800">
                  Buyer Action
                </h3>
                <label className="block text-sm font-medium text-slate-700">
                  Buyer remarks
                  <input
                    value={buyerRemarks}
                    onChange={(event) => setBuyerRemarks(event.target.value)}
                    maxLength={200}
                    className="mt-1 block w-full rounded-md border border-slate-300 px-3 py-2 font-normal"
                  />
                </label>
                <button
                  type="submit"
                  disabled={isUpdatingStatus}
                  className="mt-4 rounded-md bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {isUpdatingStatus ? "Updating..." : "Accept PR"}
                </button>
              </form>
            )}

            {canUpdateBuyerStatus && Number(prStatus) >= 3 && (
              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  submitStatusUpdate("update", {
                    pr_status_id: Number(buyerStatusId || prStatus),
                    remarks: buyerRemarks,
                  });
                }}
                className="mb-6"
              >
                <h3 className="mb-3 text-base font-semibold text-slate-800">
                  Update PR Status
                </h3>
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="text-sm font-medium text-slate-700">
                    Select status
                    <select
                      value={buyerStatusId || String(prStatus)}
                      onChange={(event) => setBuyerStatusId(event.target.value)}
                      className="mt-1 block w-full rounded-md border border-slate-300 px-3 py-2 font-normal"
                    >
                      {[3, 4, 5, 6, 7].map((statusId) => (
                        <option key={statusId} value={statusId}>
                          {PR_STATUS[statusId]}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="text-sm font-medium text-slate-700">
                    Buyer remarks
                    <input
                      value={buyerRemarks}
                      onChange={(event) => setBuyerRemarks(event.target.value)}
                      maxLength={200}
                      className="mt-1 block w-full rounded-md border border-slate-300 px-3 py-2 font-normal"
                    />
                  </label>
                </div>
                <button
                  type="submit"
                  disabled={
                    isUpdatingStatus ||
                    (Number(buyerStatusId || prStatus) === Number(prStatus) &&
                      buyerRemarks ===
                        (details.line1?.[0]?.scm_status_rem || ""))
                  }
                  className="mt-4 rounded-md bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {isUpdatingStatus ? "Updating..." : "Submit status"}
                </button>
              </form>
            )}

            {canSubmitForApproval && (
              <div>
                <h3 className="mb-3 text-base font-semibold text-slate-800">
                  Requester Action
                </h3>
                <button
                  type="button"
                  onClick={() => submitStatusUpdate("submit")}
                  disabled={isUpdatingStatus}
                  className="rounded-md bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {isUpdatingStatus ? "Submitting..." : "Submit for approval"}
                </button>
              </div>
            )}
          </Section>
        )}

        {activeTab === "activity" && (
          <Section title="Activity">
            <DetailGrid>
              <InfoField label="Created At" value={displayDate(request.created_at)} />
              <InfoField
                label="Created By"
                value={
                  details.labels?.created_by || displayUser(request.created_by)
                }
              />
              <InfoField label="Updated At" value={displayDate(request.updated_at)} />
              <InfoField
                label="Updated By"
                value={
                  details.labels?.updated_by || displayUser(request.updated_by)
                }
              />
              <InfoField
                label="Request Status"
                value={Number(request.df) === 1 ? "Deleted" : "Active"}
              />
            </DetailGrid>
            <div className="mt-6 border-t border-slate-200 pt-4">
              <h3 className="mb-3 text-sm font-semibold text-slate-800">
                PR Status History
              </h3>
              {details.status_history?.length ? (
                <ol className="space-y-3">
                  {details.status_history.map((history) => (
                    <li
                      key={history.stat_id}
                      className="rounded-md border border-slate-200 bg-slate-50 p-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                        <span className="font-medium text-slate-800">
                          {displayStatus(APPROVAL_STATUS, history.approval_status_id)}
                          {" / "}
                          {displayStatus(PR_STATUS, history.pr_status_id)}
                          {history.is_active && (
                            <span className="ml-2 rounded bg-emerald-100 px-2 py-0.5 text-xs text-emerald-800">
                              Current
                            </span>
                          )}
                        </span>
                        <span className="text-slate-500">
                          {displayDate(history.created_at)}
                          {history.created_by_name
                            ? ` · ${history.created_by_name}`
                            : ""}
                        </span>
                      </div>
                      {history.appr_status_rem && (
                        <p className="mt-2 text-sm text-slate-700">
                          Approver: {history.appr_status_rem}
                        </p>
                      )}
                      {history.scm_status_rem && (
                        <p className="mt-2 text-sm text-slate-700">
                          Buyer: {history.scm_status_rem}
                        </p>
                      )}
                    </li>
                  ))}
                </ol>
              ) : (
                <p className="text-sm text-slate-600">No status history recorded.</p>
              )}
            </div>
          </Section>
        )}
      </div>

      {actionNotice && activeTab !== "actions" && (
        <p className="mb-4 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900" role="status">
          {actionNotice}
        </p>
      )}
      <div className="flex flex-wrap gap-3 border-t border-slate-200 pt-4">
        {userRole === 0 && request.pr_status_id !== 7 && (
          <button
            type="button"
            onClick={() => showPendingAction("Request delete line items")}
            className="rounded-md bg-emerald-800 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-900"
          >
            Request for Delete line items
          </button>
        )}
        {userRole === 0 &&
          isRequester &&
          [1, 2].includes(Number(approvalStatus)) &&
          Number(request.df) === 0 && (
            <button
              type="button"
              onClick={() => showPendingAction("Delete purchase request")}
              className="rounded-md bg-red-700 px-4 py-2 text-sm font-semibold text-white hover:bg-red-800"
            >
              Delete
            </button>
          )}
        {isBuyer &&
          userId === Number(request.pr_buyer) &&
          Number(approvalStatus) === 3 &&
          Number(prStatus) !== 7 && (
            <button
              type="button"
              onClick={() =>
                router.push(
                  `/pr-details/${encodeURIComponent(request.pur_req_hdr_id)}/edit`,
                )
              }
              className="rounded-md bg-emerald-800 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-900"
            >
              Modify PO Details
            </button>
          )}
      </div>
    </div>
  );
}
