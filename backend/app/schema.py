from enum import Enum
from typing import Optional
from pydantic import BaseModel, Field


class RowStatus(str, Enum):
    pending = "pending"
    extracted = "extracted"
    needs_review = "needs_review"
    approved = "approved"
    rejected = "rejected"


class Paper(BaseModel):
    """Normalized paper metadata, as returned by the arXiv search/fetch tools."""

    id: str
    title: str
    authors: list[str]
    abstract: str
    link: str
    published: str


class ExtractedFields(BaseModel):
    """The fixed schema every paper's abstract is forced into.

    This is the contract that makes rows directly comparable in the review
    table -- every paper produces exactly these five fields, or the row is
    flagged for manual review instead of silently accepted.
    """

    problem: str = Field(description="The problem or research question the paper addresses")
    method: str = Field(description="The method or approach used")
    dataset: str = Field(description="The dataset used, or 'not specified' if none is mentioned")
    key_result: str = Field(description="The key result or finding")
    limitation: str = Field(description="A stated limitation of the work")


class PaperRecord(BaseModel):
    """One row of the review table: a paper plus its (possibly absent) extraction."""

    paper: Paper
    status: RowStatus = RowStatus.pending
    fields: Optional[ExtractedFields] = None
    error: Optional[str] = None


class RunRequest(BaseModel):
    topic: str = Field(min_length=1, max_length=300)
    max_papers: int = Field(default=10, ge=1, le=25)


class ReviewAction(BaseModel):
    paper_id: str
    action: str  # "approve" | "reject" | "edit"
    fields: Optional[ExtractedFields] = None
