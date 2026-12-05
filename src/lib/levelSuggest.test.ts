import { describe, expect, it } from "vitest";
import { suggestLevel } from "@/lib/foundation";

const a = (training_years: string, main_lifts: string, currently_training = "Yes") => ({ training_years, main_lifts, currently_training });

describe("suggested training level", () => {
  it("goes by years and lifts", () => {
    expect(suggestLevel(a("Never", ""))?.level).toBe("never");
    expect(suggestLevel(a("Less than 6 months", "Barbell squat, Deadlift, Bench press"))?.level).toBe("beginner");
    expect(suggestLevel(a("1-3 years", "Barbell squat"))?.level).toBe("intermediate");
    expect(suggestLevel(a("3+ years", "Barbell squat, Deadlift, Bench press, Pull-ups or chin-ups"))?.level).toBe("advanced");
  });
  it("moves up a fast learner and down someone with nothing to show", () => {
    expect(suggestLevel(a("6-12 months", "Barbell squat, Deadlift, Bench press"))?.level).toBe("intermediate");
    expect(suggestLevel(a("1-3 years", "None of these"))?.level).toBe("beginner");
    expect(suggestLevel(a("3+ years", "Deadlift"))?.level).toBe("intermediate");
  });
  it("takes a step off for a break, never below beginner", () => {
    expect(suggestLevel(a("3+ years", "Barbell squat, Deadlift, Bench press", "No"))?.level).toBe("intermediate");
    expect(suggestLevel(a("1-3 years", "None of these", "No"))?.level).toBe("beginner");
  });
  it("says why", () => {
    expect(suggestLevel(a("1-3 years", "Deadlift", "No"))?.why).toBe("Trained 1-3 years · 1 of 4 main lifts · not training now");
  });
  it("uses an older client's own pick", () => {
    expect(suggestLevel({ training_experience: "Intermediate" })).toEqual({ level: "intermediate", why: "They picked Intermediate themselves" });
    expect(suggestLevel({})).toBeNull();
  });
});
