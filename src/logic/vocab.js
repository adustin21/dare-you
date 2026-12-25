/* Verbs a task can start with. The parser splits on them; the phrase reader recognizes them. */
export const VERBS = new Set(
  (
    'add answer apply arrange ask attend bake book brainstorm build buy call cancel change check clean ' +
    'clear code commit compile configure contact cook copy create cut debug decide delete deliver deploy design do ' +
    'download draft draw drink drive eat edit email file fill find finish fix follow go grab help hire install invite ' +
    'iron learn line list listen load mail make meet merge message mop move name order organize pack paint pay pick ' +
    'plan play post practice prepare print publish push read record refactor register release remove renew repair ' +
    'reply report research reserve return review revise ring run schedule scan send set ship shop sign sketch sleep ' +
    'sort start study submit sweep sync take talk teach text tidy train translate try update upload vacuum visit ' +
    'walk wash watch water work workout write'
  ).split(' '),
);
