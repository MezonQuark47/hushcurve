"use client";
import { EXPLORER } from "@/lib/config";
import { useJobs, type JobStatus } from "@/state/jobs";

const STATE: Record<JobStatus, string> = {
  signing: "Waiting on your wallet",
  pending: "On its way",
  done: "Settled",
  failed: "Did not go through",
};

export function Jobs() {
  const { jobs, dismiss } = useJobs();
  if (jobs.length === 0) return null;

  return (
    <div className="jobs" aria-live="polite">
      {jobs.map((job) => (
        <div key={job.id} className="job">
          <header>
            <strong>{job.label}</strong>
            <button onClick={() => dismiss(job.id)} aria-label="Dismiss">
              ×
            </button>
          </header>
          <div className={`state ${job.status}`}>
            {STATE[job.status]}
            {job.private && job.status !== "failed" ? " · through the pool" : ""}
          </div>
          {job.status === "signing" && job.private && (
            <p>Your wallet builds a proof for this one. It can take half a minute.</p>
          )}
          {job.error && <p>{job.error}</p>}
          {job.hash && (
            <p>
              <a className="link" href={`${EXPLORER}/tx/${job.hash}`} target="_blank" rel="noreferrer">
                View transaction
              </a>
            </p>
          )}
        </div>
      ))}
    </div>
  );
}
