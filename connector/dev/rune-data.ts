/**
 * The rune tree as a live League client (en_US, patch 16.9) answered /lol-perks/v1/styles and
 * /lol-perks/v1/perks on 2026-12-07, trimmed to the fields Ward reads. Used by the mock client and the tests.
 */

export const STYLES = [
  {
    id: 8000,
    name: "Precision",
    tooltip: "Improved attacks and sustained damage",
    iconPath: "/lol-game-data/assets/v1/perk-images/Styles/7201_Precision.png",
    allowedSubStyles: [8200, 8400, 8300, 8100],
    defaultPerks: [8005, 9111, 9104, 8014, 8233, 8236, 5005, 5008, 5001],
    defaultSubStyle: 8200,
    slots: [
      {
        type: "kKeyStone",
        slotLabel: "",
        perks: [8005, 8008, 8021, 8010],
      },
      {
        type: "kMixedRegularSplashable",
        slotLabel: "",
        perks: [9101, 9111, 8009],
      },
      {
        type: "kMixedRegularSplashable",
        slotLabel: "",
        perks: [9104, 9105, 9103],
      },
      {
        type: "kMixedRegularSplashable",
        slotLabel: "",
        perks: [8014, 8017, 8299],
      },
      {
        type: "kStatMod",
        slotLabel: "",
        perks: [5008, 5005, 5007],
      },
      {
        type: "kStatMod",
        slotLabel: "",
        perks: [5008, 5010, 5001],
      },
      {
        type: "kStatMod",
        slotLabel: "",
        perks: [5011, 5013, 5001],
      },
    ],
  },
  {
    id: 8100,
    name: "Domination",
    tooltip: "Burst damage and target access ",
    iconPath: "/lol-game-data/assets/v1/perk-images/Styles/7200_Domination.png",
    allowedSubStyles: [8300, 8400, 8200, 8000],
    defaultPerks: [8112, 8139, 8140, 8135, 9111, 8014, 5005, 5008, 5001],
    defaultSubStyle: 8000,
    slots: [
      {
        type: "kKeyStone",
        slotLabel: "",
        perks: [8112, 8128, 9923],
      },
      {
        type: "kMixedRegularSplashable",
        slotLabel: "",
        perks: [8126, 8139, 8143],
      },
      {
        type: "kMixedRegularSplashable",
        slotLabel: "",
        perks: [8137, 8140, 8141],
      },
      {
        type: "kMixedRegularSplashable",
        slotLabel: "",
        perks: [8135, 8105, 8106],
      },
      {
        type: "kStatMod",
        slotLabel: "",
        perks: [5008, 5005, 5007],
      },
      {
        type: "kStatMod",
        slotLabel: "",
        perks: [5008, 5010, 5001],
      },
      {
        type: "kStatMod",
        slotLabel: "",
        perks: [5011, 5013, 5001],
      },
    ],
  },
  {
    id: 8200,
    name: "Sorcery",
    tooltip: "Empowered abilities and resource manipulation",
    iconPath: "/lol-game-data/assets/v1/perk-images/Styles/7202_Sorcery.png",
    allowedSubStyles: [8000, 8300, 8400, 8100],
    defaultPerks: [8229, 8226, 8210, 8236, 8140, 8105, 5008, 5008, 5001],
    defaultSubStyle: 8100,
    slots: [
      {
        type: "kKeyStone",
        slotLabel: "",
        perks: [8214, 8229, 8230, 8992],
      },
      {
        type: "kMixedRegularSplashable",
        slotLabel: "",
        perks: [8224, 8226, 8275],
      },
      {
        type: "kMixedRegularSplashable",
        slotLabel: "",
        perks: [8210, 8234, 8233],
      },
      {
        type: "kMixedRegularSplashable",
        slotLabel: "",
        perks: [8237, 8232, 8236],
      },
      {
        type: "kStatMod",
        slotLabel: "",
        perks: [5008, 5005, 5007],
      },
      {
        type: "kStatMod",
        slotLabel: "",
        perks: [5008, 5010, 5001],
      },
      {
        type: "kStatMod",
        slotLabel: "",
        perks: [5011, 5013, 5001],
      },
    ],
  },
  {
    id: 8300,
    name: "Inspiration",
    tooltip: "Creative tools and rule bending ",
    iconPath: "/lol-game-data/assets/v1/perk-images/Styles/7203_Whimsy.png",
    allowedSubStyles: [8100, 8200, 8400, 8000],
    defaultPerks: [8351, 8321, 8313, 8347, 8451, 8444, 5007, 5001, 5001],
    defaultSubStyle: 8400,
    slots: [
      {
        type: "kKeyStone",
        slotLabel: "",
        perks: [8351, 8360, 8369],
      },
      {
        type: "kMixedRegularSplashable",
        slotLabel: "",
        perks: [8306, 8304, 8321],
      },
      {
        type: "kMixedRegularSplashable",
        slotLabel: "",
        perks: [8313, 8352, 8345],
      },
      {
        type: "kMixedRegularSplashable",
        slotLabel: "",
        perks: [8347, 8410, 8316],
      },
      {
        type: "kStatMod",
        slotLabel: "",
        perks: [5008, 5005, 5007],
      },
      {
        type: "kStatMod",
        slotLabel: "",
        perks: [5008, 5010, 5001],
      },
      {
        type: "kStatMod",
        slotLabel: "",
        perks: [5011, 5013, 5001],
      },
    ],
  },
  {
    id: 8400,
    name: "Resolve",
    tooltip: "Durability and crowd control",
    iconPath: "/lol-game-data/assets/v1/perk-images/Styles/7204_Resolve.png",
    allowedSubStyles: [8000, 8100, 8200, 8300],
    defaultPerks: [8437, 8446, 8444, 8451, 8224, 8237, 5008, 5001, 5001],
    defaultSubStyle: 8200,
    slots: [
      {
        type: "kKeyStone",
        slotLabel: "",
        perks: [8437, 8439, 8465],
      },
      {
        type: "kMixedRegularSplashable",
        slotLabel: "",
        perks: [8446, 8463, 8401],
      },
      {
        type: "kMixedRegularSplashable",
        slotLabel: "",
        perks: [8429, 8444, 8473],
      },
      {
        type: "kMixedRegularSplashable",
        slotLabel: "",
        perks: [8451, 8453, 8242],
      },
      {
        type: "kStatMod",
        slotLabel: "",
        perks: [5008, 5005, 5007],
      },
      {
        type: "kStatMod",
        slotLabel: "",
        perks: [5008, 5010, 5001],
      },
      {
        type: "kStatMod",
        slotLabel: "",
        perks: [5011, 5013, 5001],
      },
    ],
  },
];

export const PERKS = [
  {
    id: 5001,
    name: "Health Scaling",
    shortDesc: "+10-180 Health (based on level)",
    iconPath: "/lol-game-data/assets/v1/perk-images/StatMods/StatModsHealthPlusIcon.png",
  },
  {
    id: 5005,
    name: "Attack Speed",
    shortDesc: "+10% Attack Speed",
    iconPath: "/lol-game-data/assets/v1/perk-images/StatMods/StatModsAttackSpeedIcon.png",
  },
  {
    id: 5007,
    name: "Ability Haste",
    shortDesc: "+8 <lol-uikit-tooltipped-keyword key='LinkTooltip_Description_CDR'>Ability Haste</lol-uikit-tooltipped-keyword> ",
    iconPath: "/lol-game-data/assets/v1/perk-images/StatMods/StatModsCDRScalingIcon.png",
  },
  {
    id: 5008,
    name: "Adaptive Force",
    shortDesc:
      "+9 <lol-uikit-tooltipped-keyword key='LinkTooltip_Description_Adaptive'><font color='#48C4B7'>Adaptive Force</font></lol-uikit-tooltipped-keyword>",
    iconPath: "/lol-game-data/assets/v1/perk-images/StatMods/StatModsAdaptiveForceIcon.png",
  },
  {
    id: 5010,
    name: "Move Speed",
    shortDesc: "+2.5% <lol-uikit-tooltipped-keyword key='LinkTooltip_Description_MS'>Move Speed</lol-uikit-tooltipped-keyword>",
    iconPath: "/lol-game-data/assets/v1/perk-images/StatMods/StatModsMovementSpeedIcon.png",
  },
  {
    id: 5011,
    name: "Health",
    shortDesc: "+65 Health",
    iconPath: "/lol-game-data/assets/v1/perk-images/StatMods/StatModsHealthScalingIcon.png",
  },
  {
    id: 5013,
    name: "Tenacity and Slow Resist",
    shortDesc: "+15% Tenacity and Slow Resist",
    iconPath: "/lol-game-data/assets/v1/perk-images/StatMods/StatModsTenacityIcon.png",
  },
  {
    id: 8005,
    name: "Press the Attack",
    shortDesc: "Hitting an enemy champion 3 consecutive times deals bonus damage and amplifies your damage until you leave combat with champions.",
    iconPath: "/lol-game-data/assets/v1/perk-images/Styles/Precision/PressTheAttack/PressTheAttack.png",
  },
  {
    id: 8008,
    name: "Lethal Tempo",
    shortDesc:
      "Attacking an enemy champion grants you Attack Speed, up to 6 stacks. At max stacks, deal <lol-uikit-tooltipped-keyword key='LinkTooltip_Description_AdaptiveDmg'><font color='#48C4B7'>bonus adaptive damage</font></lol-uikit-tooltipped-keyword> On-Attack.",
    iconPath: "/lol-game-data/assets/v1/perk-images/Styles/Precision/LethalTempo/LethalTempoTemp.png",
  },
  {
    id: 8009,
    name: "Presence of Mind",
    shortDesc: "Restore a small amount of mana or energy when damaging an enemy champion. Takedowns restore mana or energy.",
    iconPath: "/lol-game-data/assets/v1/perk-images/Styles/Precision/PresenceOfMind/PresenceOfMind.png",
  },
  {
    id: 8010,
    name: "Conqueror",
    shortDesc: "Gain stacks of adaptive force when attacking enemy champions. After reaching 12 stacks, heal for a portion of damage you deal to champions.",
    iconPath: "/lol-game-data/assets/v1/perk-images/Styles/Precision/Conqueror/Conqueror.png",
  },
  {
    id: 8014,
    name: "Coup de Grace",
    shortDesc: "Deal more damage to low health enemy champions.",
    iconPath: "/lol-game-data/assets/v1/perk-images/Styles/Precision/CoupDeGrace/CoupDeGrace.png",
  },
  {
    id: 8017,
    name: "Cut Down",
    shortDesc: "Deal more damage to high health enemy champions.",
    iconPath: "/lol-game-data/assets/v1/perk-images/Styles/Precision/CutDown/CutDown.png",
  },
  {
    id: 8021,
    name: "Fleet Footwork",
    shortDesc:
      "Attacking and moving builds Energy stacks. At 100 stacks, your next attack heals you and grants increased <lol-uikit-tooltipped-keyword key='LinkTooltip_Description_MS'>MS</lol-uikit-tooltipped-keyword>.",
    iconPath: "/lol-game-data/assets/v1/perk-images/Styles/Precision/FleetFootwork/FleetFootwork.png",
  },
  {
    id: 8105,
    name: "Relentless Hunter",
    shortDesc:
      "<b>Unique</b> <lol-uikit-tooltipped-keyword key='LinkTooltip_Description_Takedown'>takedowns</lol-uikit-tooltipped-keyword> grant permanent <b>out of combat <lol-uikit-tooltipped-keyword key='LinkTooltip_Description_MS'>MS</lol-uikit-tooltipped-keyword></b>. ",
    iconPath: "/lol-game-data/assets/v1/perk-images/Styles/Domination/RelentlessHunter/RelentlessHunter.png",
  },
  {
    id: 8106,
    name: "Ultimate Hunter",
    shortDesc:
      "<b>Unique</b> <lol-uikit-tooltipped-keyword key='LinkTooltip_Description_Takedown'>takedowns</lol-uikit-tooltipped-keyword> grant permanent cooldown reduction on your Ultimate. ",
    iconPath: "/lol-game-data/assets/v1/perk-images/Styles/Domination/UltimateHunter/UltimateHunter.png",
  },
  {
    id: 8112,
    name: "Electrocute",
    shortDesc:
      "Hitting a champion with 3 <b>separate</b> attacks or abilities in 3s deals bonus <lol-uikit-tooltipped-keyword key='LinkTooltip_Description_AdaptiveDmg'>adaptive damage</lol-uikit-tooltipped-keyword>.",
    iconPath: "/lol-game-data/assets/v1/perk-images/Styles/Domination/Electrocute/Electrocute.png",
  },
  {
    id: 8126,
    name: "Cheap Shot",
    shortDesc:
      "Deal bonus true damage to enemy champions with <lol-uikit-tooltipped-keyword key='LinkTooltip_Description_ImpairAct'>impaired movement or actions</lol-uikit-tooltipped-keyword>. ",
    iconPath: "/lol-game-data/assets/v1/perk-images/Styles/Domination/CheapShot/CheapShot.png",
  },
  {
    id: 8128,
    name: "Dark Harvest",
    shortDesc:
      "Damaging a low health champion inflicts <lol-uikit-tooltipped-keyword key='LinkTooltip_Description_AdaptiveDmg'>adaptive damage</lol-uikit-tooltipped-keyword> and harvests a soul from the victim.",
    iconPath: "/lol-game-data/assets/v1/perk-images/Styles/Domination/DarkHarvest/DarkHarvest.png",
  },
  {
    id: 8135,
    name: "Treasure Hunter",
    shortDesc:
      "<b>Unique</b> <lol-uikit-tooltipped-keyword key='LinkTooltip_Description_Takedown'>takedowns</lol-uikit-tooltipped-keyword> grant additional gold the first time they are collected. ",
    iconPath: "/lol-game-data/assets/v1/perk-images/Styles/Domination/TreasureHunter/TreasureHunter.png",
  },
  {
    id: 8137,
    name: "Sixth Sense",
    shortDesc:
      "On a long Cooldown, automatically sense a nearby untracked and unseen ward, tracking it for the team. <br><br>Level 11: Also reveal the ward for 10s.",
    iconPath: "/lol-game-data/assets/v1/perk-images/Styles/Domination/SixthSense/SixthSense.png",
  },
  {
    id: 8139,
    name: "Taste of Blood",
    shortDesc: "Heal when you damage an enemy champion.",
    iconPath: "/lol-game-data/assets/v1/perk-images/Styles/Domination/TasteOfBlood/GreenTerror_TasteOfBlood.png",
  },
  {
    id: 8140,
    name: "Grisly Mementos",
    shortDesc:
      "Collect 1 memento on champion <lol-uikit-tooltipped-keyword key='LinkTooltip_Description_Takedown'>takedowns</lol-uikit-tooltipped-keyword>, up to 18 total.<br><br>Gain 6 Trinket Haste for each collected.",
    iconPath: "/lol-game-data/assets/v1/perk-images/Styles/Domination/GrislyMementos/GrislyMementos.png",
  },
  {
    id: 8141,
    name: "Deep Ward",
    shortDesc:
      "Your wards in the enemy jungle are <keywordMajor>Deep</keywordMajor>, gaining Health and Duration.<br><br>Level 9: Wards in the river are also <keywordMajor>Deep</keywordMajor>.",
    iconPath: "/lol-game-data/assets/v1/perk-images/Styles/Domination/DeepWard/DeepWard.png",
  },
  {
    id: 8143,
    name: "Sudden Impact",
    shortDesc:
      "Damaging basic attacks and abilities deal bonus true damage to enemy champions after using a dash, leap, blink, teleport, or when leaving stealth.",
    iconPath: "/lol-game-data/assets/v1/perk-images/Styles/Domination/SuddenImpact/SuddenImpact.png",
  },
  {
    id: 8210,
    name: "Transcendence",
    shortDesc:
      "Gain bonuses upon reaching the following levels:<br>Level 5: +5 <lol-uikit-tooltipped-keyword key='LinkTooltip_Description_CDR'>Ability Haste</lol-uikit-tooltipped-keyword> <br>Level 8: +5 <lol-uikit-tooltipped-keyword key='LinkTooltip_Description_CDR'>Ability Haste</lol-uikit-tooltipped-keyword> <br>Level 11: On Champion takedown, reduce the remaining cooldown of basic abilities by 20%.",
    iconPath: "/lol-game-data/assets/v1/perk-images/Styles/Sorcery/Transcendence/Transcendence.png",
  },
  {
    id: 8214,
    name: "Summon Aery",
    shortDesc: "Your attacks and abilities send Aery to a target, damaging enemies or shielding allies.",
    iconPath: "/lol-game-data/assets/v1/perk-images/Styles/Sorcery/SummonAery/SummonAery.png",
  },
  {
    id: 8224,
    name: "Axiom Arcanist",
    shortDesc: "Your Ultimate has increased damage, healing, and shielding. Scoring a takedown on an enemy champion reduces your Ultimate's current cooldown.",
    iconPath: "/lol-game-data/assets/v1/perk-images/Styles/Sorcery/NullifyingOrb/Axiom_Arcanist.png",
  },
  {
    id: 8226,
    name: "Manaflow Band",
    shortDesc:
      "Hitting an enemy champion with an ability permanently increases your maximum mana by 25, up to 250 mana.<br><br>After reaching 250 bonus mana, restore 1% of your missing mana every 5 seconds.",
    iconPath: "/lol-game-data/assets/v1/perk-images/Styles/Sorcery/ManaflowBand/ManaflowBand.png",
  },
  {
    id: 8229,
    name: "Arcane Comet",
    shortDesc: "Damaging a champion with an ability hurls a damaging comet at their location.",
    iconPath: "/lol-game-data/assets/v1/perk-images/Styles/Sorcery/ArcaneComet/ArcaneComet.png",
  },
  {
    id: 8230,
    name: "Stormraider's Surge",
    shortDesc:
      "Dealing 25% of a champion's maximum health grants a burst of <lol-uikit-tooltipped-keyword key='LinkTooltip_Description_MS'>MS</lol-uikit-tooltipped-keyword> and Slow Resist. ",
    iconPath: "/lol-game-data/assets/v1/perk-images/Styles/Sorcery/PhaseRush/StormraidersSurgeRuneIcon2.png",
  },
  {
    id: 8232,
    name: "Waterwalking",
    shortDesc:
      "Gain <lol-uikit-tooltipped-keyword key='LinkTooltip_Description_MS'>MS</lol-uikit-tooltipped-keyword> and AP or AD, <lol-uikit-tooltipped-keyword key='LinkTooltip_Description_Adaptive'>adaptive</lol-uikit-tooltipped-keyword> in the river.",
    iconPath: "/lol-game-data/assets/v1/perk-images/Styles/Sorcery/Waterwalking/Waterwalking.png",
  },
  {
    id: 8233,
    name: "Absolute Focus",
    shortDesc:
      "While above 70% health, gain extra <lol-uikit-tooltipped-keyword key='LinkTooltip_Description_AdaptiveDmg'>adaptive damage</lol-uikit-tooltipped-keyword>.",
    iconPath: "/lol-game-data/assets/v1/perk-images/Styles/Sorcery/AbsoluteFocus/AbsoluteFocus.png",
  },
  {
    id: 8234,
    name: "Celerity",
    shortDesc: "All <speed>Move Speed</speed> bonuses are 7% more effective on you and gain <speed>1% Move Speed</speed>.",
    iconPath: "/lol-game-data/assets/v1/perk-images/Styles/Sorcery/Celerity/CelerityTemp.png",
  },
  {
    id: 8236,
    name: "Gathering Storm",
    shortDesc:
      "Gain increasing amounts of AD or AP, <lol-uikit-tooltipped-keyword key='LinkTooltip_Description_Adaptive'>adaptive</lol-uikit-tooltipped-keyword> over the course of the game.",
    iconPath: "/lol-game-data/assets/v1/perk-images/Styles/Sorcery/GatheringStorm/GatheringStorm.png",
  },
  {
    id: 8237,
    name: "Scorch",
    shortDesc: "Your first damaging ability hit every 10s burns champions.",
    iconPath: "/lol-game-data/assets/v1/perk-images/Styles/Sorcery/Scorch/Scorch.png",
  },
  {
    id: 8242,
    name: "Unflinching",
    shortDesc: "Gain Armor and Magic Resist when receiving crowd control.",
    iconPath: "/lol-game-data/assets/v1/perk-images/Styles/Sorcery/Unflinching/Unflinching.png",
  },
  {
    id: 8275,
    name: "Nimbus Cloak",
    shortDesc: "After casting a Summoner Spell, gain a short <speed>Move Speed</speed> increase that allows you to pass through units.",
    iconPath: "/lol-game-data/assets/v1/perk-images/Styles/Sorcery/NimbusCloak/6361.png",
  },
  {
    id: 8299,
    name: "Last Stand",
    shortDesc: "Deal more damage to champions while you are low on health.",
    iconPath: "/lol-game-data/assets/v1/perk-images/Styles/Sorcery/LastStand/LastStand.png",
  },
  {
    id: 8304,
    name: "Magical Footwear",
    shortDesc:
      "You get free boots at 12 min but you cannot buy boots before then. Each <lol-uikit-tooltipped-keyword key='LinkTooltip_Description_Takedown'>takedown</lol-uikit-tooltipped-keyword> you get makes your boots come 45s sooner.",
    iconPath: "/lol-game-data/assets/v1/perk-images/Styles/Inspiration/MagicalFootwear/MagicalFootwear.png",
  },
  {
    id: 8306,
    name: "Hextech Flashtraption",
    shortDesc: "While Flash is on cooldown it is replaced by <i>Hexflash</i>.<br><br><i>Hexflash</i>: Channel, then blink to a new location.",
    iconPath: "/lol-game-data/assets/v1/perk-images/Styles/Inspiration/HextechFlashtraption/HextechFlashtraption.png",
  },
  {
    id: 8313,
    name: "Triple Tonic",
    shortDesc:
      "Upon reaching level 3, gain an Elixir of Avarice.<br>Upon reaching level 6, gain an Elixir of Force.<br>Upon reaching level 9, gain an Elixir of Skill. ",
    iconPath: "/lol-game-data/assets/v1/perk-images/Styles/Inspiration/PerfectTiming/AlchemistCabinet.png",
  },
  {
    id: 8316,
    name: "Jack Of All Trades",
    shortDesc:
      "For each different stat gained from items, gain one Jack stack. Each stack grants you <speed>1 Ability Haste</speed>.<br><br>Gain bonus <lol-uikit-tooltipped-keyword key='LinkTooltip_Description_Adaptive'>Adaptive Force</lol-uikit-tooltipped-keyword> at 5 and 10 stacks.",
    iconPath: "/lol-game-data/assets/v1/perk-images/Styles/Inspiration/JackOfAllTrades/JackofAllTrades2.png",
  },
  {
    id: 8321,
    name: "Cash Back",
    shortDesc: "Get some gold back when you purchase Legendary Items.",
    iconPath: "/lol-game-data/assets/v1/perk-images/Styles/Inspiration/CashBack/CashBack2.png",
  },
  {
    id: 8345,
    name: "Biscuit Delivery",
    shortDesc: "Gain a free Biscuit every 2 min, until 6 min. Consuming or selling a Biscuit permanently increases your max health and restores health.",
    iconPath: "/lol-game-data/assets/v1/perk-images/Styles/Inspiration/BiscuitDelivery/BiscuitDelivery.png",
  },
  {
    id: 8347,
    name: "Cosmic Insight",
    shortDesc: "+<attention>18</attention> Summoner Spell Haste<br>+<attention>10</attention> Item Haste",
    iconPath: "/lol-game-data/assets/v1/perk-images/Styles/Inspiration/CosmicInsight/CosmicInsight.png",
  },
  {
    id: 8351,
    name: "Glacial Augment",
    shortDesc: "Immobilizing an enemy champion will cause 3 glacial rays that slow nearby enemies and reduce their damage to your allies.",
    iconPath: "/lol-game-data/assets/v1/perk-images/Styles/Inspiration/GlacialAugment/GlacialAugment.png",
  },
  {
    id: 8352,
    name: "Time Warp Tonic",
    shortDesc: "Potions grant some restoration immediately.",
    iconPath: "/lol-game-data/assets/v1/perk-images/Styles/Inspiration/TimeWarpTonic/TimeWarpTonic.png",
  },
  {
    id: 8360,
    name: "Unsealed Spellbook",
    shortDesc: "Swap Summoner Spells while out of combat. Swapping to unique Summoner Spells will increase the rate at which you can make future swaps.",
    iconPath: "/lol-game-data/assets/v1/perk-images/Styles/Inspiration/UnsealedSpellbook/UnsealedSpellbook.png",
  },
  {
    id: 8369,
    name: "First Strike",
    shortDesc: "When you initiate champion combat, deal 7% extra damage for 3 seconds and gain gold based on damage dealt.",
    iconPath: "/lol-game-data/assets/v1/perk-images/Styles/Inspiration/FirstStrike/FirstStrike.png",
  },
  {
    id: 8401,
    name: "Shield Bash",
    shortDesc:
      "Whenever you gain a shield, your next basic attack against a champion deals bonus <lol-uikit-tooltipped-keyword key='LinkTooltip_Description_Adaptive'><font color='#48C4B7'>adaptive</font></lol-uikit-tooltipped-keyword> damage.",
    iconPath: "/lol-game-data/assets/v1/perk-images/Styles/Resolve/MirrorShell/MirrorShell.png",
  },
  {
    id: 8410,
    name: "Approach Velocity",
    shortDesc:
      "Bonus <lol-uikit-tooltipped-keyword key='LinkTooltip_Description_MS'>MS</lol-uikit-tooltipped-keyword> towards nearby enemy champions that are <lol-uikit-tooltipped-keyword key='LinkTooltip_Description_ImpairMov'>movement impaired</lol-uikit-tooltipped-keyword>, increased for enemy champions that you impair.",
    iconPath: "/lol-game-data/assets/v1/perk-images/Styles/Resolve/ApproachVelocity/ApproachVelocity.png",
  },
  {
    id: 8429,
    name: "Conditioning",
    shortDesc: "After 12 min gain +8 Armor and +8 Magic Resist and increase your Armor and Magic Resist by 3%.",
    iconPath: "/lol-game-data/assets/v1/perk-images/Styles/Resolve/Conditioning/Conditioning.png",
  },
  {
    id: 8437,
    name: "Grasp of the Undying",
    shortDesc: "Every 4s your next attack on a champion deals bonus magic damage, heals you, and permanently increases your health.",
    iconPath: "/lol-game-data/assets/v1/perk-images/Styles/Resolve/GraspOfTheUndying/GraspOfTheUndying.png",
  },
  {
    id: 8439,
    name: "Aftershock",
    shortDesc:
      "After <lol-uikit-tooltipped-keyword key='LinkTooltip_Description_Immobilize'>immobilizing</lol-uikit-tooltipped-keyword> an enemy champion gain defenses and later deal a burst of magic damage around you.",
    iconPath: "/lol-game-data/assets/v1/perk-images/Styles/Resolve/VeteranAftershock/VeteranAftershock.png",
  },
  {
    id: 8444,
    name: "Second Wind",
    shortDesc: "After taking damage from an enemy champion heal back some missing health over time. ",
    iconPath: "/lol-game-data/assets/v1/perk-images/Styles/Resolve/SecondWind/SecondWind.png",
  },
  {
    id: 8446,
    name: "Demolish",
    shortDesc: "Your third attack against turrets deals bonus damage.",
    iconPath: "/lol-game-data/assets/v1/perk-images/Styles/Resolve/Demolish/Demolish.png",
  },
  {
    id: 8451,
    name: "Overgrowth",
    shortDesc: "Gain permanent max health when minions or monsters die near you.",
    iconPath: "/lol-game-data/assets/v1/perk-images/Styles/Resolve/Overgrowth/Overgrowth.png",
  },
  {
    id: 8453,
    name: "Revitalize",
    shortDesc: "Gain 5% Heal and Shield Power.<br><br>Heals and shields you cast or receive are 10% stronger on targets below 40% health.",
    iconPath: "/lol-game-data/assets/v1/perk-images/Styles/Resolve/Revitalize/Revitalize.png",
  },
  {
    id: 8463,
    name: "Font of Life",
    shortDesc:
      "<lol-uikit-tooltipped-keyword key='LinkTooltip_Description_ImpairMov'>Impairing</lol-uikit-tooltipped-keyword> the movement of an enemy champion heals nearby allied champions. ",
    iconPath: "/lol-game-data/assets/v1/perk-images/Styles/Resolve/FontOfLife/FontOfLife.png",
  },
  {
    id: 8465,
    name: "Guardian",
    shortDesc:
      "Guard allies you cast spells on and those that are very nearby. If you or a guarded ally would take damage based on level, you're both granted a shield.",
    iconPath: "/lol-game-data/assets/v1/perk-images/Styles/Resolve/Guardian/Guardian.png",
  },
  {
    id: 8473,
    name: "Bone Plating",
    shortDesc:
      "After taking damage from an enemy champion, the next 3 spells or attacks you receive from them deal 30-60 (based on level) less damage.<br><br>Duration: 1.5s<br>Cooldown: 55s",
    iconPath: "/lol-game-data/assets/v1/perk-images/Styles/Resolve/BonePlating/BonePlating.png",
  },
  {
    id: 8992,
    name: "Deathfire Touch",
    shortDesc: "Damaging a champion with an ability burns them over time.",
    iconPath: "/lol-game-data/assets/v1/perk-images/Styles/Sorcery/DeathfireTouch/DEATHFIRE_TOUCH_KEYSTONE.png",
  },
  {
    id: 9101,
    name: "Absorb Life",
    shortDesc: "Killing a target heals you.",
    iconPath: "/lol-game-data/assets/v1/perk-images/Styles/Precision/AbsorbLife/AbsorbLife.png",
  },
  {
    id: 9103,
    name: "Legend: Bloodline",
    shortDesc:
      "<lol-uikit-tooltipped-keyword key='LinkTooltip_Description_Takedown'>Takedowns</lol-uikit-tooltipped-keyword> on enemies grant permanent<b> Life Steal</b>, up to a cap. Once the cap is reached, increase your max health. Weaker earlier but stronger later game than other Legend Runes.",
    iconPath: "/lol-game-data/assets/v1/perk-images/Styles/Precision/LegendBloodline/LegendBloodline.png",
  },
  {
    id: 9104,
    name: "Legend: Alacrity",
    shortDesc:
      "<lol-uikit-tooltipped-keyword key='LinkTooltip_Description_Takedown'>Takedowns</lol-uikit-tooltipped-keyword> on enemies grant permanent <b>Attack Speed</b>. ",
    iconPath: "/lol-game-data/assets/v1/perk-images/Styles/Precision/LegendAlacrity/LegendAlacrity.png",
  },
  {
    id: 9105,
    name: "Legend: Haste",
    shortDesc:
      "<lol-uikit-tooltipped-keyword key='LinkTooltip_Description_Takedown'>Takedowns</lol-uikit-tooltipped-keyword> on enemies grant permanent Basic Ability <b>Haste</b>. ",
    iconPath: "/lol-game-data/assets/v1/perk-images/Styles/Precision/LegendHaste/LegendHaste.png",
  },
  {
    id: 9111,
    name: "Triumph",
    shortDesc:
      "<lol-uikit-tooltipped-keyword key='LinkTooltip_Description_Takedown'>Takedowns</lol-uikit-tooltipped-keyword> restore 5% of your missing health and grant an additional 20 gold. ",
    iconPath: "/lol-game-data/assets/v1/perk-images/Styles/Precision/Triumph.png",
  },
  {
    id: 9923,
    name: "Hail of Blades",
    shortDesc: "Gain a large amount of Attack Speed and <trueDamage>bonus true damage</trueDamage> for the first 3 attacks made against enemy champions.",
    iconPath: "/lol-game-data/assets/v1/perk-images/Styles/Domination/HailOfBlades/HailOfBlades.png",
  },
];
