export interface EntityCoreDispatchMission {
  readonly missionId?: string;
  readonly scope?: string;
  readonly intakeSource?: string;
  readonly sourceEntityTaskId?: string | null;
  readonly sourceCoordinationMessageId?: string | null;
  readonly tasks?: readonly Record<string, unknown>[];
}

export interface AcceptedEntityCoreHandoffMessage {
  readonly messageId?: string;
  readonly senderSystem?: string;
  readonly senderId?: string;
  readonly recipientSystem?: string;
  readonly recipientId?: string;
  readonly messageType?: string;
  readonly entityTaskRef?: string | null;
  readonly missionRef?: string | null;
  readonly status?: string;
}

/** Returns null when dispatch is permitted; otherwise returns a bounded block reason. */
export function getEntityCoreMissionDispatchBlockReason(
  mission: EntityCoreDispatchMission | null | undefined,
  acceptedMessage: AcceptedEntityCoreHandoffMessage | Record<string, unknown> | null | undefined,
): string | null;
