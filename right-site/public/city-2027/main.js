const topics = [
  {
    title: "売る時期から、考える。",
    description: "いくらで、いつまでに売りたいか。住み替えや引き渡しの予定も含めて整理できます。",
  },
  {
    title: "住みたい街から、考える。",
    description: "通勤、買い物、休日の過ごし方。間取りや予算と一緒に、暮らしに合う条件を探します。",
  },
  {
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
const drawer = document.querySelector("#mobile-menu");
let hoveredOption = null;

function animateIn(element, start, duration) {
  if (motion.matches || document.documentElement.hasAttribute("data-paused") || !element.animate) return;
  element.getAnimations?.().forEach((animation) => animation.cancel());
  element.animate(
    [start, { opacity: 1, transform: "none" }],
    { duration, easing: "cubic-bezier(.19,1,.22,1)" },
  );
}

function stopTransitions() {
  if (!motion.matches && !document.documentElement.hasAttribute("data-paused")) return;
  for (const element of [digit, topic, drawer]) {
    element.getAnimations?.().forEach((animation) => animation.cancel());
  }
}

motion.addEventListener?.("change", stopTransitions);
new MutationObserver(stopTransitions).observe(document.documentElement, { attributeFilter: ["data-paused"] });

if ("IntersectionObserver" in window) {
  const observer = new IntersectionObserver(([entry]) => {
    if (!entry.isIntersecting || entry.intersectionRatio < .2) return;
    animateIn(topic, { opacity: .25, transform: "translateY(14px)" }, 420);
    observer.disconnect();
  }, { threshold: .2 });
  observer.observe(topic);
}

// Leave the header navigation available if modal dialogs are unsupported.
if (typeof drawer.showModal === "function") {
  const toggle = document.querySelector(".menu-toggle");
  const desktopNav = document.querySelector(".mast nav");
  const links = desktopNav.cloneNode(true);
  const contact = document.querySelector(".mast-contact").cloneNode(true);
  contact.removeAttribute("class");
  links.append(contact);
  drawer.querySelector(".menu-panel").append(links);
  toggle.hidden = false;
  desktopNav.parentElement.classList.add("drawer-ready");

  toggle.addEventListener("click", () => {
    drawer.showModal();
    toggle.setAttribute("aria-expanded", "true");
    animateIn(drawer, { transform: "translateX(100%)" }, 350);
  });
  drawer.addEventListener("close", () => toggle.setAttribute("aria-expanded", String(drawer.open)));
  drawer.addEventListener("click", (event) => {
    if (event.target === drawer || event.target.closest(".menu-close, a")) drawer.close();
  });
  window.matchMedia("(max-width: 800px)").addEventListener("change", (event) => {
    if (!event.matches && drawer.open) {
      drawer.close();
      desktopNav.querySelector("a").focus({ preventScroll: true });
    }
  });
}

function highlightParcel(option) {
  topic.dataset.parcel = option?.dataset.index ?? topic.dataset.active;
}

function selectTopic(button) {
  const { index } = button.dataset;
  highlightParcel(button);
  if (topic.dataset.active === index) return;

  buttons.forEach((option) => option.setAttribute("aria-pressed", String(option === button)));
  topic.dataset.active = index;
  topicTitle.textContent = topics[index].title;
  description.textContent = topics[index].description;
  digit.textContent = String(Number(index) + 1);

  animateIn(digit, { opacity: 0, transform: "translateY(.45em)" }, 320);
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
