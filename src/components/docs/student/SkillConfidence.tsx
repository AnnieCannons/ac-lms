import { DocH2, DocH3, DocP, DocList, DocTip, DocNote, DocStep } from '@/components/docs/DocComponents'

export default function SkillConfidence() {
  return (
    <>
      <h1 className="text-2xl font-bold text-dark-text mb-1">Confidence Tracker</h1>
      <p className="text-sm text-muted-text mb-8">Rate how confident you feel on the skills you practice, set goals, and see your progress over time.</p>

      <DocH2>What Is the Confidence Tracker?</DocH2>
      <DocP>
        Your instructors tag assignments with the skills they help you practice, such as HTML, Git, or Presenting. When you turn in an assignment for the first time, you can rate how confident you feel on each skill from 1 to 10. Over time, your ratings show how your confidence grows, and when you reach a goal you can share what helped, so you can see how your studying shows up in your confidence and lean on what works for you.
      </DocP>
      <DocP>
        It is a tool for your own reflection, and you are in charge of it. There are no right or wrong ratings, and where you are today is simply where you are today. Your ratings and goals are <strong>not part of your grades</strong>, and they are not used when your work is graded.
      </DocP>

      <DocH2>Rating Skills When You Turn In an Assignment</DocH2>
      <DocP>
        If an assignment has tagged skills, a <strong>How confident do you feel on the following skill(s)?</strong> card appears above the Submit button the first time you turn it in.
      </DocP>
      <DocList>
        <li><strong>It is always optional.</strong> Rate every skill, some of them, or none.</li>
        <li><strong>It only appears on your first submission.</strong> If you resubmit after a revision, you will not be asked again.</li>
      </DocList>
      <DocH3>How to rate a skill</DocH3>
      <DocStep number={1}>Open an assignment that has tagged skills.</DocStep>
      <DocStep number={2}>Find the <strong>How confident do you feel on the following skill(s)?</strong> card above the Submit button.</DocStep>
      <DocStep number={3}>For each skill you want to rate, pick a number from 1 to 10.</DocStep>
      <DocStep number={4}>If you like, set a goal for a skill you rated below 10 (see Setting a Goal below), or click <strong>Skip</strong>.</DocStep>
      <DocStep number={5}>Click <strong>Submit</strong>.</DocStep>

      <DocH2>Setting a Goal</DocH2>
      <DocP>
        After you rate a skill below 10, you can choose to set a goal for it, or skip it. If you set one, you fill in three things, in this order:
      </DocP>
      <DocStep number={1}><strong>A target rating.</strong> Pick a number higher than your current rating, up to 10. We suggest two higher, and you can change it.</DocStep>
      <DocStep number={2}><strong>A target date.</strong> Any day after today. We suggest one week from now, and you can change it.</DocStep>
      <DocStep number={3}><strong>A study plan.</strong> Choose the ways you plan to work on this skill, or write in your own.</DocStep>
      <DocNote>
        <DocList>
          <li>You can set a goal later from <strong>My Confidence Tracker</strong> if you skipped it when adding a rating.</li>
          <li>A skill has one goal at a time. Once you reach it, you can set a new one.</li>
          <li>Your target date is a guide, not a deadline. If it passes, the goal stays open and you can keep going at your own pace.</li>
        </DocList>
      </DocNote>

      <DocH2>Skills You Feel Confident On</DocH2>
      <DocP>
        When your latest rating of a skill is 10, it becomes a skill you are <strong>maintaining</strong>. On an assignment, your maintaining skills appear together in one collapsed row, <strong>Still feeling confident on your maintaining skills?</strong>, already at 10. If you leave them alone, nothing is saved for them. If one no longer feels like a 10, open the row and pick a lower number, and it moves to your <strong>growing</strong> skills.
      </DocP>
      <DocTip>
        Lowering a rating is completely okay. Confidence naturally goes up and down, especially with skills you have not used for a while. Choose the number that feels true for you today.
      </DocTip>

      <DocH2>After You Turn In</DocH2>
      <DocP>Depending on your ratings, you may see a short message next to your <strong>Turned in</strong> confirmation.</DocP>
      <DocList>
        <li><strong>Progress.</strong> If you rate a skill higher than last time, you will see something like &ldquo;Your confidence in Git went up from 4 to 6.&rdquo;</li>
        <li>
          <strong>Reaching a goal.</strong> If your rating meets or passes a goal you set, you will see a celebration, and it asks <strong>What helped you reach your goal?</strong> Choose everything that applies, or skip.
        </li>
        <li><strong>Reaching 10.</strong> The first time you rate a skill 10, you will see a short celebration. If you were below 10 and get back to 10, you are invited to share what helped. A skill rated 10 moves to your maintaining skills.</li>
      </DocList>

      <DocH2>My Confidence Tracker</DocH2>
      <DocP>
        Open <strong>Tools → Confidence Tracker</strong> in the top navigation bar to see the skills you have rated in all your courses. The <strong>Skills</strong> tab sorts them into <strong>Skills you&apos;re growing</strong> (latest rating below 10) and <strong>Skills you&apos;re maintaining</strong> (latest rating 10).
      </DocP>
      <DocP>
        Use <strong>Choose skills to view</strong> in each section to pick the skills you want to see. Each one shows:
      </DocP>
      <DocList>
        <li>A chart of your ratings over time in all courses.</li>
        <li>Your latest rating beside your <strong>Current goal</strong>, its target date, and your planned study methods. A skill with no goal shows <strong>Set a goal</strong>.</li>
        <li>Your earlier goals, and what helped you reach the ones you reached.</li>
      </DocList>

      <DocH2>Patterns: What Tends to Help You</DocH2>
      <DocP>
        The <strong>Patterns</strong> tab collects your own &ldquo;what helped&rdquo; answers. For each method you chose, it shows how many times it helped.
      </DocP>
      <DocNote>
        Patterns describe what has gone along with your progress. They do not prove a method caused it, and every student is different.
      </DocNote>

      <DocH2>Who Can See Your Ratings</DocH2>
      <DocList>
        <li><strong>You</strong> see everything on your own My Confidence Tracker page.</li>
        <li><strong>Instructors and staff</strong> can see your ratings, goals and &ldquo;what helped&rdquo; answers. They use them to understand how you and your class are growing and which kinds of support help. They cannot answer questions or set goals for you.</li>
        <li><strong>TAs and other students</strong> cannot see them.</li>
      </DocList>
    </>
  )
}
