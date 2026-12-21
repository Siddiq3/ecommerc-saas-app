import { StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { StepScreen } from '../../src/components/StepScreen.jsx';
import { Button, Caption, Field } from '../../src/components/ui.jsx';
import { PunchCardFace } from '../../src/components/loyalty.jsx';
import { useOnboarding } from '../../src/state/onboarding.jsx';
import { space } from '../../src/theme.js';

/**
 * Step 3, last part: an optional punch card. Customers get a stamp when they shop in person (they scan the
 * shop's code) and when a website order is delivered. Skipping is fine: it can be turned on later from
 * Account → Punch card, with every other setting there.
 */
const KHATA_ONLY = ['books', 'agri', 'garage', 'pharmacy'];

const loyaltyErrors = ({ target, rewardText }) => {
  const errors = {};
  const n = Number(target);
  if (!Number.isInteger(n) || n < 3 || n > 20) errors.target = 'Between 3 and 20 stamps.';
  if (rewardText.trim().length < 2) errors.rewardText = 'Write the reward, like 1 kg apples free.';
  return errors;
};

export default function Loyalty() {
  const router = useRouter();
  const { draft, update } = useOnboarding();
  const answers = draft.loyalty;
  const set = (key) => (value) => update('loyalty', { [key]: key === 'target' ? value.replace(/\D/g, '') : value });
  const errors = answers.tried ? loyaltyErrors(answers) : {};

  const go = () => router.push(KHATA_ONLY.includes(draft.usage) ? '/onboarding/building' : '/onboarding/design');
  const turnOn = () => {
    if (Object.keys(loyaltyErrors(answers)).length) return update('loyalty', { tried: true });
    update('loyalty', { on: true });
    return go();
  };
  const skip = () => {
    update('loyalty', { on: false });
    go();
  };

  return (
    <StepScreen
      step={3}
      from={0.78}
      progress={0.82}
      title="Reward customers who come back?"
      subtitle="A punch card: one stamp each visit and each delivered online order. A full card wins the reward. Free, and you can do this later."
      onBack={() => router.back()}
      footer={(
        <View style={styles.footer}>
          <Button title="Turn on punch card" size="lg" onPress={turnOn} />
          <Button title="Skip for now" size="lg" variant="secondary" onPress={skip} />
        </View>
      )}
    >
      <PunchCardFace
        shopName={draft.business.name || 'Your shop'}
        name="Loyalty card"
        target={Math.min(Math.max(Number(answers.target) || 3, 3), 20)}
        rewardText={answers.rewardText || 'Your reward'}
        colour="#e2511e"
        punched={2}
      />
      <View style={styles.fields}>
        <Field
          label="Stamps for the reward"
          placeholder="10"
          value={answers.target}
          onChangeText={set('target')}
          keyboardType="number-pad"
          maxLength={2}
          error={errors.target}
        />
        <Field
          label="Reward"
          placeholder="1 kg apples free"
          value={answers.rewardText}
          onChangeText={set('rewardText')}
          maxLength={80}
          error={errors.rewardText}
        />
        <Caption>You can share each stamp with the customer on WhatsApp from the order screen.</Caption>
      </View>
    </StepScreen>
  );
}

const styles = StyleSheet.create({
  footer: { gap: space.sm },
  fields: { marginTop: space.lg, gap: space.sm },
});
