import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Dialog, ProgressBar, Steps, plural, stepIndex } from "./ui";

test("steps mark completed and current steps accessibly", () => {
  render(<Steps current={stepIndex("review")} />);
  expect(screen.getByText("Review").closest("li")).toHaveAttribute("aria-current", "step");
  expect(screen.getAllByText("(done)")).toHaveLength(4);
});

test("progress bar reports percentage", () => {
  render(<ProgressBar done={250} total={1000} label="Processing rows" />);
  expect(screen.getByRole("progressbar", { name: "Processing rows" })).toHaveAttribute("aria-valuenow", "25");
  expect(screen.getByText("250 of 1,000 rows (25%)")).toBeInTheDocument();
});

test("dialog closes with Escape", async () => {
  const onClose = vi.fn();
  render(<Dialog open title="Hello" onClose={onClose}><p>Body</p></Dialog>);
  expect(screen.getByRole("dialog", { name: "Hello" })).toBeInTheDocument();
  await userEvent.keyboard("{Escape}");
  expect(onClose).toHaveBeenCalled();
});

test("plural", () => {
  expect(plural(1, "contact", "contacts")).toBe("1 contact");
  expect(plural(1200, "contact", "contacts")).toBe("1,200 contacts");
});
