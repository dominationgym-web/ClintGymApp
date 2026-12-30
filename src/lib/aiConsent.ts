import { Alert } from "react-native";

// Asking before anything goes to the outside AI company (Apple 5.1.2(i),
// 2026-12-30). The same wording everywhere: sign-up, the one-time pop-up for
// clients who joined earlier, and Profile › Account. The answer is saved in
// clients.ai_consent (0260) and the edge functions check it.
export const AI_CONSENT_TITLE = "Can AI help your coach?";
export const AI_CONSENT_BODY =
  "If you say yes, the app sends your first name, check-ins, training, sleep, steps, pain and injuries, food likes and any history files sent for you to Anthropic, an AI company in the United States. Its AI, Claude, writes your coach a short daily summary, adjusts your meal plan and reads your old training history.";
export const AI_CONSENT_FOOTNOTE = "It's your choice. The app works without it, and you can change your mind any time under Profile › Account.";
export const AI_CONSENT_TICK =
  "Optional: I agree to my first name and health and training information being sent to Anthropic, an AI company in the United States, to help my coach.";

/** A trainer's file can name people who never signed up, so the trainer confirms before it's sent. */
export function confirmAiUpload(): Promise<boolean> {
  return new Promise((resolve) =>
    Alert.alert(
      "Send this to the AI reader?",
      "The names and details in these files, and your client list where it's needed to match names, go to Anthropic, an AI company in the United States, to be read. Only send them if your clients have agreed to that.",
      [
        { text: "Cancel", style: "cancel", onPress: () => resolve(false) },
        { text: "My clients agreed", onPress: () => resolve(true) },
      ],
      { cancelable: false },
    ),
  );
}
