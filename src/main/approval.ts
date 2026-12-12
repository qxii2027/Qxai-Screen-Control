import type { ApprovalDecision, ApprovalRequest } from '@shared/types'

interface PendingApproval {
  request: ApprovalRequest
  resolve: (decision: ApprovalDecision) => void
}

export class ApprovalGate {
  private readonly pending = new Map<string, PendingApproval>()

  request(request: ApprovalRequest): Promise<ApprovalDecision> {
    return new Promise<ApprovalDecision>((resolve) => {
      this.pending.set(request.id, { request, resolve })
    })
  }

  respond(id: string, decision: ApprovalDecision): boolean {
    const pending = this.pending.get(id)
    if (!pending) return false
    this.pending.delete(id)
    pending.resolve(decision)
    return true
  }

  rejectAll(decision: ApprovalDecision = 'deny'): void {
    const entries = [...this.pending.values()]
    this.pending.clear()
    for (const entry of entries) entry.resolve(decision)
  }

  hasPending(): boolean {
    return this.pending.size > 0
  }

  pendingRequests(): ApprovalRequest[] {
    return [...this.pending.values()].map((entry) => entry.request)
  }
}
