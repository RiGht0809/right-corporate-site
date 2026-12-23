const topics = [
  {
    category: "売却",
    title: "売る時期から、考える。",
    description: "いくらで、いつまでに売りたいか。住み替えや引き渡しの予定も含めて整理できます。",
  },
  {
    category: "購入",
    title: "住みたい街から、考える。",
    description: "通勤、買い物、休日の過ごし方。間取りや予算と一緒に、暮らしに合う条件を探します。",
  },
  {
    category: "相続",
    title: "手元にある資料から、考える。",
    description: "相続した家や土地をどうするか。場所や今の使い方など、分かっていることからお聞きします。",
  },
];

const buttons = Array.from(document.querySelectorAll("[data-index]"));
const topic = document.querySelector(".topic");
const topicTitle = document.querySelector("#topic-title");
const description = document.querySelector("#topic-description");
const digit = document.querySelector("#digit");
const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
let hoveredOption = null;

function highlightParcel(option) {
  topic.dataset.parcel = option?.dataset.index ?? topic.dataset.active;
}

function selectTopic(button) {
  const { index } = button.dataset;
  highlightParcel(button);
  if (topic.dataset.active === index) return;

  buttons.forEach((option) => option.setAttribute("aria-pressed", String(option === button)));
  topic.dataset.active = index;
  document.querySelector(".topic-link").href = "/contact?topic=" + encodeURIComponent(topics[index].category) + "#form";
  topicTitle.textContent = topics[index].title;
  description.textContent = topics[index].description;
  digit.textContent = String(Number(index) + 1);

  if (!motion.matches && typeof digit.animate === "function") {
    digit.getAnimations().forEach((animation) => animation.cancel());
    digit.animate(
      [{ opacity: 0, transform: "translateY(.32em)" }, { opacity: 1, transform: "translateY(0)" }],
      { duration: 245, easing: "cubic-bezier(.19,1,.22,1)" },
    );
  }
}

buttons.forEach((button) => {
  button.addEventListener("click", () => selectTopic(button));
  button.addEventListener("pointerenter", (event) => {
    if (event.pointerType === "touch") return;
    hoveredOption = button;
    highlightParcel(button);
  });
  button.addEventListener("pointerleave", (event) => {
    if (event.pointerType === "touch") return;
    hoveredOption = null;
    highlightParcel(buttons.find((option) => option.matches(":focus-visible")));
  });
  button.addEventListener("focus", () => {
    if (button.matches(":focus-visible")) highlightParcel(button);
  });
  button.addEventListener("blur", () => highlightParcel(hoveredOption));
});
