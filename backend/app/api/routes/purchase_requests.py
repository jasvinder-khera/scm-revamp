from datetime import date, datetime
from decimal import Decimal, InvalidOperation
from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy import and_, cast, or_, String
from sqlalchemy.orm import Session, aliased

from app import models
from app.api.deps import get_current_user
from app.database import get_db

router = APIRouter()


class BuyerReassignmentInput(BaseModel):
    buyer_id: int = Field(gt=0)


class PurchaseRequestStatusAction(BaseModel):
    action: str = Field(min_length=1, max_length=20)
    pr_status_id: Optional[int] = None
    remarks: Optional[str] = Field(default=None, max_length=1000)


class PurchaseRequestPoLineUpdate(BaseModel):
    line_id: int = Field(gt=0)
    po_no: Optional[str] = Field(default=None, max_length=250)
    po_creation_date: Optional[date] = None
    po_rls_date: Optional[date] = None
    po_exp_date: Optional[date] = None
    po_action: Optional[str] = Field(default=None, max_length=100)
    po_status: Optional[str] = Field(default=None, max_length=100)


class PurchaseRequestPoDetailsUpdate(BaseModel):
    lines: List[PurchaseRequestPoLineUpdate] = Field(min_length=1)


def _full_name(first_name: Optional[str], last_name: Optional[str]) -> str:
    return " ".join(name for name in (first_name, last_name) if name)


def _buyer_id(bid: str) -> int:
    try:
        return int(bid)
    except ValueError as error:
        raise HTTPException(status_code=400, detail="bid must be 'all' or a buyer ID") from error


@router.get("/purchase-requests/{bid}")
def get_all_purchase_requests(
    bid: str,
    start: int = Query(0, ge=0),
    length: int = Query(5, ge=1, le=500),
    draw: int = Query(0, ge=0),
    search_value: str = Query("", alias="search[value]", max_length=100),
    current_user: models.Users = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    try:
        user_role = int(current_user.user_role)
    except (TypeError, ValueError) as error:
        raise HTTPException(status_code=403, detail="Unauthorized role") from error

    pr = models.PurReqHdrNew
    buyer_user = aliased(models.Users)
    requestor_user = aliased(models.Users)
    approver_user = aliased(models.Users)
    cc_user = aliased(models.Users)
    group_field = aliased(models.GroupField)
    sub_group_field = aliased(models.SubGroupField)
    approval_status = aliased(models.CmApprovalStatus)
    pr_status = aliased(models.CmPrStatus)

    query = (
        db.query(
            pr,
            buyer_user.fname.label("buyer_fname"),
            buyer_user.lname.label("buyer_lname"),
            requestor_user.fname.label("requestor_fname"),
            requestor_user.lname.label("requestor_lname"),
            approver_user.fname.label("approver_fname"),
            approver_user.lname.label("approver_lname"),
            cc_user.fname.label("cc_fname"),
            cc_user.lname.label("cc_lname"),
            group_field.descptn.label("group_field_name"),
            sub_group_field.descptn.label("sub_group_field_name"),
            approval_status.apr_stat_descrip.label("approval_status_name"),
            pr_status.pr_stat_descrip.label("pr_status_name"),
        )
        .outerjoin(
            buyer_user,
            and_(buyer_user.id == pr.pr_buyer, buyer_user.df == 0),
        )
        .outerjoin(requestor_user, requestor_user.id == pr.id)
        .outerjoin(approver_user, approver_user.id == pr.pr_approver_id)
        .outerjoin(cc_user, cc_user.id == cast(pr.cc2, models.Integer))
        .outerjoin(
            group_field,
            and_(group_field.group_field_id == pr.group_field_id, group_field.df == 0),
        )
        .outerjoin(
            sub_group_field,
            and_(
                sub_group_field.sub_group_field_id == pr.sub_group_field_id,
                sub_group_field.df == 0,
            ),
        )
        .outerjoin(approval_status, approval_status.approval_status_id == pr.approval_status_id)
        .outerjoin(pr_status, pr_status.pr_status_id == pr.pr_status_id)
        .filter(
            pr.df == 0,
            pr.pr_date >= date(2023, 1, 1),
            pr.pr_buyer != 9,
        )
    )

    if user_role == 0 and bid == "req":
            query = query.filter(pr.id == current_user.id)
    elif user_role == 1 and bid == "apr":
        approver_requests = (
            db.query(models.ApprovalStat.pur_req_hdr_id)
            .filter(models.ApprovalStat.modifier_id == current_user.id)
            .subquery()
        )
        query = query.filter(pr.pur_req_hdr_id.in_(approver_requests))
    elif user_role == 2:
        query = query.filter(pr.pr_buyer == current_user.id)
    elif user_role == 3 or current_user.department_head == 1:
        if bid != "all":
            raise HTTPException(status_code=400, detail="This role must request bid='all'")
    else:
        raise HTTPException(status_code=403, detail="Unauthorized role or bid")

    records_total = query.count()
    if search_value.strip():
        pattern = f"%{search_value.strip()}%"
        query = query.filter(
            or_(
                pr.prno.ilike(pattern),
                pr.pr_subject.ilike(pattern),
                pr.po_num.ilike(pattern),
                cast(pr.pr_date, String).ilike(pattern),
            )
        )

    records_filtered = query.count()
    results = (
        query.order_by(pr.pur_req_hdr_id.desc())
        .offset(start)
        .limit(length)
        .all()
    )

    data = []
    for index, row in enumerate(results):
        request = row[0]
        data.append(
            {
                "s_no": start + index + 1,
                "pur_req_hdr_id": request.pur_req_hdr_id,
                "group_field": row.group_field_name or "",
                "sub_group_field": row.sub_group_field_name or "",
                "pr_no": request.prno or "",
                "approval_status": row.approval_status_name or "",
                "req_name": _full_name(row.requestor_fname, row.requestor_lname),
                "date": request.pr_date.isoformat() if request.pr_date else None,
                "pr_subject": request.pr_subject or "",
                "pr_status": row.pr_status_name or "",
                "pr_approve_date": (
                    request.approve_date.isoformat() if request.approve_date else None
                ),
                "resale_cus_name": request.resale_cus_name or "",
                "po_num": request.po_num or "",
                "Approver": _full_name(row.approver_fname, row.approver_lname),
                "pr_priority": request.pr_priority,
                "pr_buyer": _full_name(row.buyer_fname, row.buyer_lname),
                "buyer_remark": "",
                "cc_user": _full_name(row.cc_fname, row.cc_lname) or request.cc2 or "",
            }
        )

    return {
        "draw": draw,
        "recordsTotal": records_total,
        "recordsFiltered": records_filtered,
        "data": data,
    }


@router.get("/purchase-requests/{bid}/line-items")
def get_purchase_request_line_items(
    bid: str,
    start: int = Query(0, ge=0),
    length: int = Query(5, ge=1, le=500),
    draw: int = Query(0, ge=0),
    search_value: str = Query("", alias="search[value]", max_length=100),
    status_filter: Optional[str] = Query(None, max_length=50),
    po_no_filter: Optional[str] = Query(None, max_length=20),
    current_user: models.Users = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    try:
        user_role = int(current_user.user_role)
    except (TypeError, ValueError) as error:
        raise HTTPException(status_code=403, detail="Unauthorized role") from error

    pr = models.PurReqHdrNew
    line = models.PurReqLine
    line_user = aliased(models.Users)
    buyer_user = aliased(models.Users)
    cc_user = aliased(models.Users)
    group_field = aliased(models.GroupField)
    sub_group_field = aliased(models.SubGroupField)
    approval_status = aliased(models.CmApprovalStatus)
    pr_status = aliased(models.CmPrStatus)
    plant = aliased(models.CmPlant)

    query = (
        db.query(
            pr,
            line,
            line_user.fname.label("line_user_fname"),
            line_user.lname.label("line_user_lname"),
            buyer_user.fname.label("buyer_fname"),
            buyer_user.lname.label("buyer_lname"),
            cc_user.fname.label("cc_fname"),
            cc_user.lname.label("cc_lname"),
            group_field.descptn.label("group_field_name"),
            sub_group_field.descptn.label("sub_group_field_name"),
            approval_status.apr_stat_descrip.label("approval_status_name"),
            pr_status.pr_stat_descrip.label("pr_status_name"),
            plant.plnt_code.label("plant_code"),
        )
        .join(line, line.pur_req_hdr_id == pr.pur_req_hdr_id)
        .join(
            line_user,
            and_(line_user.id == line.created_by, line_user.df == 0),
        )
        .outerjoin(buyer_user, and_(buyer_user.id == pr.pr_buyer, buyer_user.df == 0))
        .outerjoin(cc_user, and_(cc_user.id == cast(pr.cc2, models.Integer), cc_user.df == 0))
        .outerjoin(
            group_field,
            and_(group_field.group_field_id == pr.group_field_id, group_field.df == 0),
        )
        .outerjoin(
            sub_group_field,
            and_(
                sub_group_field.sub_group_field_id == pr.sub_group_field_id,
                sub_group_field.df == 0,
            ),
        )
        .outerjoin(approval_status, approval_status.approval_status_id == pr.approval_status_id)
        .outerjoin(pr_status, pr_status.pr_status_id == pr.pr_status_id)
        .outerjoin(plant, and_(plant.cm_plnt_id == line.cm_plnt_id, plant.df == 0))
        .filter(
            pr.df == 0,
            line.df == 0,
            pr.pr_date >= date(2023, 1, 1),
            line_user.id != 9,
            or_(pr.pr_status_id != 2, pr.pr_status_id.is_(None)),
        )
    )

    if user_role == 0 and bid == "req":
            query = query.filter(pr.id == current_user.id)
    elif user_role == 1 and bid == "apr":
        approver_requests = (
            db.query(models.ApprovalStat.pur_req_hdr_id)
            .filter(models.ApprovalStat.modifier_id == current_user.id)
            .subquery()
        )
        query = query.filter(pr.pur_req_hdr_id.in_(approver_requests))
    elif user_role == 2:
        if bid != "all":
            query = query.filter(pr.pr_buyer == _buyer_id(bid))
    elif user_role == 3 or current_user.department_head == 1:
        if bid != "all":
            raise HTTPException(status_code=400, detail="This role must request bid='all'")
    else:
        raise HTTPException(status_code=403, detail="Unauthorized role or bid")

    records_total = query.count()

    if status_filter == "PO Released":
        query = query.filter(line.po_action == "PO Released")
    elif status_filter == "PR Closed":
        query = query.filter(pr.pr_status_id == 7)
    elif status_filter == "Open PR":
        query = query.filter(or_(line.po_status == "Open", line.po_status.is_(None)))
    elif status_filter == "PO No. Present":
        query = query.filter(line.po_no.is_not(None), line.po_no != "")
    elif status_filter == "PO No. Empty":
        query = query.filter(or_(line.po_no.is_(None), line.po_no == ""))
    elif status_filter == "po_no_empty_approve_pr":
        query = query.filter(
            pr.approval_status_id == 3,
            or_(line.po_no.is_(None), line.po_no == ""),
        )
    elif status_filter == "Approved PR":
        query = query.filter(pr.approval_status_id == 3)
    elif status_filter == "Non-Approved PR":
        query = query.filter(
            or_(pr.approval_status_id != 3, pr.approval_status_id.is_(None))
        )

    if po_no_filter == "present":
        query = query.filter(line.po_no.is_not(None), line.po_no != "")
    elif po_no_filter == "empty":
        query = query.filter(
            or_(
                and_(line.po_no.is_(None), pr.approve_by.is_not(None)),
                line.po_no == "",
            )
        )

    if search_value.strip():
        pattern = f"%{search_value.strip()}%"
        query = query.filter(
            or_(
                pr.prno.ilike(pattern),
                cast(pr.pr_date, String).ilike(pattern),
                line.cm_mat_id.ilike(pattern),
                pr.pr_subject.ilike(pattern),
            )
        )

    records_filtered = query.count()
    results = (
        query.order_by(pr.pur_req_hdr_id.desc(), line.pur_req_line_id.asc())
        .offset(start)
        .limit(length)
        .all()
    )

    data = []
    today = date.today()
    for row in results:
        request, request_line = row[0], row[1]
        data.append(
            {
                "group_field": row.group_field_name or "",
                "sub_group_field": row.sub_group_field_name or "",
                "Pr_no": request.prno or "",
                "pr_date": request.pr_date.isoformat() if request.pr_date else "",
                "material_desc": request_line.cm_mat_id or "N/A",
                "requestor": _full_name(row.line_user_fname, row.line_user_lname) or "N/A",
                "approval_status": row.approval_status_name or "",
                "pr_stat": row.pr_status_name or "",
                "pr_Approved_date": (
                    request.approve_date.isoformat() if request.approve_date else ""
                ),
                "customer_name": request.resale_cus_name or "",
                "customer_po_no": request.po_num or "",
                "buyer": _full_name(row.buyer_fname, row.buyer_lname),
                "item_type": request_line.item_type or "",
                "plant_code": row.plant_code or "",
                "mat_detail": request_line.mat_detail or "",
                "mc_ph_cc": request_line.part_no or "N/A",
                "quantity": request_line.item_quan or 0,
                "received_qty": request_line.received_qty,
                "po_no": request_line.po_no or "",
                "po_creation_date": (
                    request_line.po_creation_date.isoformat()
                    if request_line.po_creation_date
                    else ""
                ),
                "po_rls_date": (
                    request_line.po_rls_date.isoformat() if request_line.po_rls_date else ""
                ),
                "po_action": request_line.po_action or "",
                "status": (
                    "PR Closed"
                    if request_line.po_status == "Open"
                    else "PO Closed"
                    if request_line.po_status == "Close"
                    else request_line.po_status or ""
                ),
                "pr_ageing": (
                    max((today - request.pr_date).days, 0) if request.pr_date else None
                ),
                "cc_user": _full_name(row.cc_fname, row.cc_lname) or request.cc2 or "",
                "id": request.pur_req_hdr_id,
            }
        )

    return {
        "draw": draw,
        "recordsTotal": records_total,
        "recordsFiltered": records_filtered,
        "data": data,
    }
    
@router.get("/deleted-purchase-requests")
def get_deleted_purchase_requests(
    start: int = Query(0, ge=0),
    length: int = Query(5, ge=1, le=500),
    draw: int = Query(0, ge=0),
    search_value: str = Query("", alias="search[value]", max_length=100),
    current_user: models.Users = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    try:
        user_role = int(current_user.user_role)
    except (TypeError, ValueError) as error:
        raise HTTPException(status_code=403, detail="Unauthorized role") from error

    pr = models.PurReqHdrNew
    buyer_user = aliased(models.Users)
    requestor_user = aliased(models.Users)
    approver_user = aliased(models.Users)
    cc_user = aliased(models.Users)
    group_field = aliased(models.GroupField)
    sub_group_field = aliased(models.SubGroupField)
    pr_status = aliased(models.CmPrStatus)

    query = (
        db.query(
            pr,
            buyer_user.fname.label("buyer_fname"),
            buyer_user.lname.label("buyer_lname"),
            requestor_user.fname.label("requestor_fname"),
            requestor_user.lname.label("requestor_lname"),
            approver_user.fname.label("approver_fname"),
            approver_user.lname.label("approver_lname"),
            cc_user.fname.label("cc_fname"),
            cc_user.lname.label("cc_lname"),
            group_field.descptn.label("group_field_name"),
            sub_group_field.descptn.label("sub_group_field_name"),
            pr_status.pr_stat_descrip.label("pr_status_name"),
        )
        .outerjoin(
            buyer_user,
            and_(buyer_user.id == pr.pr_buyer, buyer_user.df == 1),   # df=1, not 0
        )
        .outerjoin(requestor_user, requestor_user.id == pr.id)        # pr.id == requestor user id
        .outerjoin(approver_user, approver_user.id == pr.pr_approver_id)
        .outerjoin(cc_user, cc_user.id == cast(pr.cc2, models.Integer))
        .outerjoin(
            group_field,
            and_(group_field.group_field_id == pr.group_field_id, group_field.df == 0),
        )
        .outerjoin(
            sub_group_field,
            and_(
                sub_group_field.sub_group_field_id == pr.sub_group_field_id,
                sub_group_field.df == 0,
            ),
        )
        .outerjoin(pr_status, pr_status.pr_status_id == pr.pr_status_id)
        .filter(
            pr.df == 1,
            pr.pr_date >= date(2023, 1, 1),
            # NO pr_buyer != 9 — Laravel doesn't filter this in the deleted view
        )
    )

    # ---- Role filter (order matters) ----
    if current_user.department_head == 1 or user_role == 3:
        pass
    elif user_role == 1:
        query = query.filter(pr.pr_approver_id == current_user.id)
    elif user_role == 2:
        query = query.filter(pr.pr_buyer == current_user.id)
    elif user_role == 0:
        query = query.filter(pr.created_by == current_user.id)
    else:
        raise HTTPException(status_code=403, detail="Unauthorized role")

    # ---- Search ----
    if search_value.strip():
        pattern = f"%{search_value.strip()}%"
        query = query.filter(
            or_(
                pr.prno.ilike(pattern),
                pr.pr_subject.ilike(pattern),
                pr.po_num.ilike(pattern),
                cast(pr.pr_date, String).ilike(pattern),
            )
        )

    total_records = query.count()

    results = (
        query.order_by(pr.pur_req_hdr_id.desc())
        .offset(start)
        .limit(length)
        .all()
    )

    data = []
    for index, row in enumerate(results):
        request = row[0]
        data.append({
            "s_no": start + index + 1,
            "group_field": row.group_field_name or " ",
            "sub_group_field": row.sub_group_field_name or "",
            "pr_no": request.prno or "",
            "req_name": _full_name(row.requestor_fname, row.requestor_lname),
            "date": request.pr_date.isoformat() if request.pr_date else None,
            "pr_subject": request.pr_subject or "",
            "pr_status": row.pr_status_name or "",
            "pr_approve_date": (
                request.approve_date.isoformat() if request.approve_date else None
            ),
            "resale_cus_name": request.resale_cus_name or "",
            "po_num": request.po_num or "",
            "Approver": _full_name(row.approver_fname, row.approver_lname),
            "pr_priority": request.pr_priority,
            "pr_buyer": _full_name(row.buyer_fname, row.buyer_lname),
            "buyer_remark": "",
            "cc_user": _full_name(row.cc_fname, row.cc_lname) or request.cc2 or "",
        })

    return {
        "draw": draw,
        "recordsTotal": total_records,
        "recordsFiltered": total_records,
        "data": data,
    }


@router.get("/purchase-requests/{pr_id}/details")
def get_purchase_request_details(
    pr_id: int,
    current_user: models.Users = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    request = (
        db.query(models.PurReqHdrNew)
        .filter(
            models.PurReqHdrNew.pur_req_hdr_id == pr_id,
            models.PurReqHdrNew.df == 0,
        )
        .first()
    )
    if not request:
        raise HTTPException(status_code=404, detail="Purchase request not found")

    try:
        is_admin = int(current_user.user_role) == 3
    except (TypeError, ValueError):
        is_admin = False

    is_cc_user = str(current_user.id) == (request.cc2 or "").strip()
    if not (
        current_user.id == request.created_by
        or is_cc_user
        or current_user.id == request.pr_approver_id
        or current_user.id == request.pr_buyer
        or is_admin
        or current_user.department_head == 1
    ):
        raise HTTPException(status_code=403, detail="Unauthorized action.")

    lines = (
        db.query(models.PurReqLine)
        .filter(
            models.PurReqLine.pur_req_hdr_id == pr_id,
            models.PurReqLine.df == 0,
        )
        .all()
    )
    status_remarks = (
        db.query(models.ApprovalStat.scm_status_rem)
        .filter(
            models.ApprovalStat.pur_req_hdr_id == pr_id,
            models.ApprovalStat.flag == 0,
        )
        .all()
    )
    status_history = (
        db.query(models.ApprovalStat)
        .filter(models.ApprovalStat.pur_req_hdr_id == pr_id)
        .order_by(models.ApprovalStat.stat_id.asc())
        .all()
    )
    attachments = (
        db.query(models.Attachments)
        .filter(
            models.Attachments.pur_req_hdr_id == pr_id,
            models.Attachments.df == 0,
        )
        .all()
    )

    try:
        cc_user_id = int(request.cc2) if request.cc2 else None
    except (TypeError, ValueError):
        cc_user_id = None

    user_ids = {
        user_id
        for user_id in (
            request.id,
            request.pr_approver_id,
            request.pr_buyer,
            cc_user_id,
            request.created_by,
            request.updated_by,
            *(history.created_by for history in status_history),
        )
        if user_id is not None
    }
    users = (
        db.query(models.Users.id, models.Users.fname, models.Users.lname)
        .filter(models.Users.id.in_(user_ids))
        .all()
        if user_ids
        else []
    )
    user_names = {
        user.id: _full_name(user.fname, user.lname)
        for user in users
    }
    status_history_data = [
        {
            "stat_id": history.stat_id,
            "approval_status_id": history.approval_status_id,
            "pr_status_id": history.pr_status_id,
            "appr_status_rem": history.appr_status_rem,
            "scm_status_rem": history.scm_status_rem,
            "created_at": history.created_at,
            "created_by": history.created_by,
            "created_by_name": (
                user_names.get(history.created_by) or ""
            ).title() or None,
            "is_active": history.flag == 0,
        }
        for history in status_history
    ]

    plant_ids = {line.cm_plnt_id for line in lines if line.cm_plnt_id is not None}
    plants = (
        db.query(models.CmPlant.cm_plnt_id, models.CmPlant.plnt_code)
        .filter(models.CmPlant.cm_plnt_id.in_(plant_ids))
        .all()
        if plant_ids
        else []
    )
    plant_codes = {plant.cm_plnt_id: plant.plnt_code for plant in plants}

    uom_ids = {line.cm_uom_id for line in lines if line.cm_uom_id is not None}
    uoms = (
        db.query(models.CmUom.cm_uom_id, models.CmUom.uom, models.CmUom.uom_text)
        .filter(models.CmUom.cm_uom_id.in_(uom_ids))
        .all()
        if uom_ids
        else []
    )
    uom_names = {
        uom.cm_uom_id: f"{uom.uom}-{uom.uom_text}"
        for uom in uoms
    }

    line_data = []
    for line in lines:
        line_record = {
            column.name: getattr(line, column.name)
            for column in models.PurReqLine.__table__.columns
        }
        line_record["plant_code"] = plant_codes.get(line.cm_plnt_id)
        line_record["uom_name"] = uom_names.get(line.cm_uom_id)
        line_data.append(line_record)

    labels = {
        "group_field": (
            db.query(models.GroupField.descptn)
            .filter(models.GroupField.group_field_id == request.group_field_id)
            .scalar()
            if request.group_field_id is not None
            else None
        ),
        "sub_group_field": (
            db.query(models.SubGroupField.descptn)
            .filter(
                models.SubGroupField.sub_group_field_id == request.sub_group_field_id
            )
            .scalar()
            if request.sub_group_field_id is not None
            else None
        ),
        "function": (
            db.query(models.Func.descptn)
            .filter(models.Func.function_id == request.functn)
            .scalar()
            if request.functn is not None
            else None
        ),
        "requester": (user_names.get(request.id) or "").title() or None,
        "approver": (user_names.get(request.pr_approver_id) or "").title() or None,
        "buyer": (user_names.get(request.pr_buyer) or "").title() or None,
        "cc_user": (user_names.get(cc_user_id) or "").title() or None,
        "created_by":(user_names.get(request.created_by) or "").title() or None,
        "updated_by": (user_names.get(request.updated_by) or "").title() or None,
        "approval_status": (
            db.query(models.CmApprovalStatus.apr_stat_descrip)
            .filter(
                models.CmApprovalStatus.approval_status_id
                == request.approval_status_id
            )
            .scalar()
            if request.approval_status_id is not None
            else None
        ),
        "pr_status": (
            db.query(models.CmPrStatus.pr_stat_descrip)
            .filter(models.CmPrStatus.pr_status_id == request.pr_status_id)
            .scalar()
            if request.pr_status_id is not None
            else None
        ),
    }

    return {
        "query_line": line_data,
        "line1": [{"scm_status_rem": row.scm_status_rem} for row in status_remarks],
        "status_history": status_history_data,
        "attch": [{"name": attachment.name} for attachment in attachments],
        "labels": labels,
        "newData2": {
            column.name: getattr(request, column.name)
            for column in models.PurReqHdrNew.__table__.columns
        },
        "newLineData2": line_data,
        "newattachment": [
            {
                column.name: getattr(attachment, column.name)
                for column in models.Attachments.__table__.columns
            }
            for attachment in attachments
        ],
    }


@router.patch("/purchase-requests/{pr_id}/buyer")
def reassign_purchase_request_buyer(
    pr_id: int,
    reassignment: BuyerReassignmentInput,
    current_user: models.Users = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    try:
        user_role = int(current_user.user_role)
    except (TypeError, ValueError) as error:
        raise HTTPException(status_code=403, detail="Unauthorized role") from error

    if user_role != 2:
        raise HTTPException(
            status_code=403,
            detail="Only buyers can reassign purchase requests.",
        )

    request = (
        db.query(models.PurReqHdrNew)
        .filter(
            models.PurReqHdrNew.pur_req_hdr_id == pr_id,
            models.PurReqHdrNew.df == 0,
        )
        .first()
    )
    if not request:
        raise HTTPException(status_code=404, detail="Purchase request not found")
    if request.pr_buyer != current_user.id:
        raise HTTPException(
            status_code=403,
            detail="Only the currently assigned buyer can reassign this request.",
        )

    buyer = (
        db.query(models.Users)
        .filter(
            models.Users.id == reassignment.buyer_id,
            models.Users.user_role == "2",
            or_(models.Users.df == 0, models.Users.df.is_(None)),
        )
        .first()
    )
    if not buyer:
        raise HTTPException(status_code=422, detail="Select an active buyer.")

    request.pr_buyer = buyer.id
    request.updated_by = current_user.id
    db.commit()

    return {
        "status": True,
        "message": "Purchase request buyer updated.",
        "data": {
            "buyer_id": buyer.id,
            "buyer_name": _full_name(buyer.fname, buyer.lname).title(),
        },
    }


@router.patch("/purchase-requests/{pr_id}/status")
def update_purchase_request_status(
    pr_id: int,
    status_action: PurchaseRequestStatusAction,
    current_user: models.Users = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    try:
        user_role = int(current_user.user_role)
    except (TypeError, ValueError) as error:
        raise HTTPException(status_code=403, detail="Unauthorized role") from error

    request = (
        db.query(models.PurReqHdrNew)
        .filter(
            models.PurReqHdrNew.pur_req_hdr_id == pr_id,
            models.PurReqHdrNew.df == 0,
        )
        .with_for_update()
        .first()
    )
    if not request:
        raise HTTPException(status_code=404, detail="Purchase request not found")

    action = status_action.action
    remarks = (status_action.remarks or "").strip() or None
    old_approval_status = request.approval_status_id
    old_pr_status = request.pr_status_id
    new_approval_status = old_approval_status
    new_pr_status = old_pr_status
    approval_remarks = None
    buyer_remarks = None

    if action == "submit":
        if user_role != 0 or request.id != current_user.id:
            raise HTTPException(status_code=403, detail="Only the requester can submit this PR.")
        if old_approval_status != 1 or old_pr_status != 1:
            raise HTTPException(status_code=409, detail="This PR is not awaiting requester submission.")

        has_lines = (
            db.query(models.PurReqLine.pur_req_line_id)
            .filter(
                models.PurReqLine.pur_req_hdr_id == pr_id,
                models.PurReqLine.df == 0,
            )
            .first()
        )
        try:
            total = Decimal(str(request.pr_total or "0"))
        except (InvalidOperation, ValueError) as error:
            raise HTTPException(status_code=422, detail="The PR total is invalid.") from error
        if not has_lines or not total.is_finite() or total <= 0:
            raise HTTPException(
                status_code=422,
                detail="Add at least one line item and a non-zero PR total before submitting.",
            )
        new_approval_status = 2
        action_description = "Requester submitted PR for approval."
    elif action in {"approve", "reject"}:
        if user_role != 1 or request.pr_approver_id != current_user.id:
            raise HTTPException(status_code=403, detail="Only the assigned approver can decide this PR.")
        if old_approval_status != 2 or old_pr_status != 1:
            raise HTTPException(status_code=409, detail="This PR is not pending approver action.")

        if action == "approve":
            new_approval_status = 3
            approval_remarks = remarks
            action_description = "Approver approved PR."
        else:
            new_approval_status = 4
            new_pr_status = 2
            approval_remarks = remarks
            action_description = "Approver rejected PR."
    elif action in {"accept", "update"}:
        if user_role != 2 or request.pr_buyer != current_user.id:
            raise HTTPException(status_code=403, detail="Only the assigned buyer can update this PR.")
        if old_approval_status != 3:
            raise HTTPException(status_code=409, detail="This PR has not been approved for buyer action.")
        if len(remarks or "") > 200:
            raise HTTPException(status_code=422, detail="Buyer remarks cannot exceed 200 characters.")

        if action == "accept":
            if old_pr_status != 1:
                raise HTTPException(status_code=409, detail="This PR has already been accepted by a buyer.")
            new_pr_status = 3
            action_description = "Buyer accepted PR."
        else:
            if old_pr_status not in {3, 4, 5, 6}:
                raise HTTPException(status_code=409, detail="This PR cannot be updated to another buyer status.")
            if status_action.pr_status_id not in {3, 4, 5, 6, 7}:
                raise HTTPException(status_code=422, detail="Select a valid buyer PR status.")
            new_pr_status = status_action.pr_status_id
            action_description = "Buyer updated PR status."
        buyer_remarks = remarks
    else:
        raise HTTPException(status_code=422, detail="Select a valid PR status action.")

    active_status_rows = (
        db.query(models.ApprovalStat)
        .filter(
            models.ApprovalStat.pur_req_hdr_id == pr_id,
            models.ApprovalStat.flag == 0,
        )
        .with_for_update()
        .all()
    )
    if len(active_status_rows) != 1:
        raise HTTPException(
            status_code=409,
            detail="The PR must have exactly one active status history record.",
        )

    now = datetime.now()
    active_status = active_status_rows[0]
    active_status.flag = 1
    db.add(
        models.LogTracePr(
            table_name="approval_stat",
            main_id=active_status.stat_id,
            col_name="flag",
            old_val="0",
            new_val="1",
            action=action_description,
            updated_at=now.date(),
            updated_at_time=now.time().replace(microsecond=0),
            updated_by=current_user.id,
        )
    )
    db.add(
        models.ApprovalStat(
            pur_req_hdr_id=pr_id,
            prno=request.prno,
            id=request.id,
            modifier_id=request.pr_approver_id,
            old_approval_status_id=old_approval_status,
            old_pr_status_id=old_pr_status,
            approval_status_id=new_approval_status,
            pr_status_id=new_pr_status,
            flag=0,
            pr_df=0,
            appr_status_rem=approval_remarks,
            scm_status_rem=buyer_remarks,
            created_at=now.date(),
            created_by=current_user.id,
        )
    )

    request.approval_status_id = new_approval_status
    request.pr_status_id = new_pr_status
    request.updated_at = now
    request.updated_by = current_user.id
    if action in {"approve", "accept", "update"}:
        request.approve_date = now.date()
        request.approve_by = current_user.id
    else:
        request.approve_date = None
        request.approve_by = None

    db.commit()
    return {
        "status": True,
        "message": action_description,
        "data": {
            "approval_status_id": new_approval_status,
            "pr_status_id": new_pr_status,
        },
    }


@router.patch("/purchase-requests/{pr_id}/po-details")
def update_purchase_request_po_details(
    pr_id: int,
    update: PurchaseRequestPoDetailsUpdate,
    current_user: models.Users = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    try:
        user_role = int(current_user.user_role)
    except (TypeError, ValueError) as error:
        raise HTTPException(status_code=403, detail="Unauthorized role") from error

    if user_role != 2:
        raise HTTPException(
            status_code=403,
            detail="Only buyers can update PO details.",
        )

    request = (
        db.query(models.PurReqHdrNew)
        .filter(
            models.PurReqHdrNew.pur_req_hdr_id == pr_id,
            models.PurReqHdrNew.df == 0,
        )
        .with_for_update()
        .first()
    )
    if not request:
        raise HTTPException(status_code=404, detail="Purchase request not found")
    if request.pr_buyer != current_user.id:
        raise HTTPException(
            status_code=403,
            detail="Only the assigned buyer can update these PO details.",
        )
    if request.approval_status_id != 3 or request.pr_status_id == 7:
        raise HTTPException(
            status_code=409,
            detail="PO details cannot be updated for this PR status.",
        )

    line_ids = [line.line_id for line in update.lines]
    if len(line_ids) != len(set(line_ids)):
        raise HTTPException(status_code=422, detail="Duplicate line items were submitted.")

    lines_by_id = {
        line.pur_req_line_id: line
        for line in (
            db.query(models.PurReqLine)
            .filter(
                models.PurReqLine.pur_req_hdr_id == pr_id,
                models.PurReqLine.df == 0,
                models.PurReqLine.pur_req_line_id.in_(line_ids),
            )
            .with_for_update()
            .all()
        )
    }
    if len(lines_by_id) != len(line_ids):
        raise HTTPException(
            status_code=422,
            detail="One or more submitted line items do not belong to this PR.",
        )

    allowed_actions = {
        "PO Released",
        "Material/Service Recieved and Closed",
    }
    status_labels = {"PR Closed": "Open", "PO Closed": "Close"}
    allowed_statuses = {"Open", "Close"}
    for submitted_line in update.lines:
        po_no = (submitted_line.po_no or "").strip() or None
        po_status = status_labels.get(
            submitted_line.po_status or "",
            submitted_line.po_status,
        )
        if submitted_line.po_action and submitted_line.po_action not in allowed_actions:
            raise HTTPException(status_code=422, detail="Select a valid PO action.")
        if po_status not in allowed_statuses | {None, ""}:
            raise HTTPException(status_code=422, detail="Select a valid PO status.")
        if bool(po_no) != bool(submitted_line.po_exp_date):
            raise HTTPException(
                status_code=422,
                detail="PO Number and Material Delivery Date must both be provided or both be empty.",
            )

    now = datetime.now()
    updated_lines = 0
    for submitted_line in update.lines:
        line = lines_by_id[submitted_line.line_id]
        new_values = {
            "po_no": (submitted_line.po_no or "").strip() or None,
            "po_creation_date": submitted_line.po_creation_date,
            "po_rls_date": submitted_line.po_rls_date,
            "po_exp_date": submitted_line.po_exp_date,
            "po_action": "PO Closed",
            "po_status": "Material/Service Recieved and Closed",
        }
        changed = False
        for field, new_value in new_values.items():
            old_value = getattr(line, field)
            if old_value == new_value:
                continue
            setattr(line, field, new_value)
            changed = True
            db.add(
                models.LogTracePr(
                    table_name="pur_req_line",
                    main_id=line.pur_req_line_id,
                    col_name=field,
                    old_val=str(old_value) if old_value is not None else "",
                    new_val=str(new_value) if new_value is not None else "",
                    action="Update PO details",
                    updated_at=now.date(),
                    updated_at_time=now.time().replace(microsecond=0),
                    updated_by=current_user.id,
                )
            )
        if changed:
            line.updated_at = now.date()
            line.updated_by = current_user.id
            updated_lines += 1

    if updated_lines:
        request.updated_at = now
        request.updated_by = current_user.id
        db.commit()
        message = "PO details updated successfully."
    else:
        db.rollback()
        message = "No PO details were changed."

    return {
        "status": True,
        "message": message,
        "data": {"updated_lines": updated_lines},
    }