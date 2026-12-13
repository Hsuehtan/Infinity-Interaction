/** An operator may release a stranded unknown submission without inventing its outcome.
 * If it is later reconciled to a running task, it consumes a slot again.
 * Only pass a source-code SQL alias, never user input.
 */
export function activeGenerationPredicate(alias: 'j' = 'j') {
  return `${alias}.status IN ('queued','preparing','submitting','submit_unknown','running','ingesting','cancel_requested')
    AND NOT (${alias}.status='submit_unknown' AND EXISTS (
      SELECT 1 FROM generic_submission_reviews capacity_review
      WHERE capacity_review.job_id=${alias}.id AND capacity_review.response->>'capacityReleased'='true'
    ))`;
}
