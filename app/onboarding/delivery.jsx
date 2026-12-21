import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { StepScreen } from '../../src/components/StepScreen.jsx';
import { Body, Button, Caption, Field, Heading, Row, Toggle, Touchable } from '../../src/components/ui.jsx';
import { Segmented } from '../../src/components/DeliveryMethodEditor.jsx';
import { useOnboarding } from '../../src/state/onboarding.jsx';
import { blankQuickDelivery, quickDeliverySettings, withArea } from '../../src/lib/delivery.js';
import { RETURN_WINDOW_MAX_DAYS, tradeFromForm } from '../../src/lib/policies.js';
import { colors, radius, space } from '../../src/theme.js';

/**
 * Step 3, part three — local stores only (Food & Grocery): where they deliver, what it costs,
 * how fast, and whether they take returns.
 *
 * All of this is in Settings already, but an owner who never opens Settings sold to
 * "everywhere in India, 2–7 days, 7-day returns" — wrong for a fruit shop that delivers in the
 * next street today. Asked here, before the store exists, it is right from the first order.
 */
export default function Delivery() {
  const router = useRouter();
  const { draft, update } = useOnboarding();
  const answers = draft.delivery ?? blankQuickDelivery(draft.business.pincode);
  const { returns } = draft;

  // The first visit starts from the shop's own pincode; going back and forth keeps the edits.
  useEffect(() => {
    if (!draft.delivery) update('delivery', blankQuickDelivery(draft.business.pincode));
  }, [draft.delivery, draft.business.pincode, update]);

  const [newArea, setNewArea] = useState('');
  const [areaError, setAreaError] = useState(null);
  const [errors, setErrors] = useState({});

  const set = (key) => (value) => {
    update('delivery', { ...answers, [key]: value });
    setErrors({});
  };
  const setReturns = (key) => (value) => {
    update('returns', { [key]: value });
    setErrors({});
  };

  const addArea = () => {
    const result = withArea({ serviceablePincodePrefixes: answers.areas }, newArea);
    if (result.error) return setAreaError(result.error);
    set('areas')(result.settings.serviceablePincodePrefixes);
    setNewArea('');
    setAreaError(null);
    return undefined;
  };

  const next = () => {
    const shipping = quickDeliverySettings(answers);
    const trade = tradeFromForm(returns);
    if (!shipping.ok || !trade.ok) {
      setErrors({ ...(shipping.errors ?? {}), returns: trade.error });
      return;
    }
    router.push('/onboarding/loyalty');
  };

  return (
    <StepScreen
      step={3}
      from={0.7}
      progress={0.78}
      title="How do you deliver?"
      subtitle="Customers see this before they order. You can change it any time in Settings."
      onBack={() => router.back()}
      footer={<Button title="Continue" size="lg" onPress={next} />}
    >
      <Heading style={styles.heading}>Where you deliver</Heading>
      <Caption style={styles.intro}>
        {answers.areas.length === 0
          ? 'Everywhere. Add pincodes to deliver only to those areas. Pickup is never limited.'
          : 'Only these pincodes. Use the first digits to cover an area: 5000 covers 500001–500099.'}
      </Caption>
      {answers.areas.length > 0 ? (
        <View style={styles.chips}>
          {answers.areas.map((prefix) => (
            <Touchable
              key={prefix}
              onPress={() => set('areas')(answers.areas.filter((p) => p !== prefix))}
              accessibilityLabel={`Remove ${prefix}`}
              style={styles.chip}
            >
              <Body style={styles.chipText}>{prefix}</Body>
              <Ionicons name="close" size={14} color={colors.ink600} />
            </Touchable>
          ))}
        </View>
      ) : null}
      <Row gap={space.sm} align="flex-start">
        <Field
          placeholder="Enter a pincode"
          value={newArea}
          onChangeText={(value) => { setNewArea(value.replace(/\D/g, '')); setAreaError(null); }}
          keyboardType="number-pad"
          maxLength={6}
          accessibilityLabel="Pincode to deliver to"
          error={areaError}
          containerStyle={{ flex: 1 }}
        />
        <Button title="Add" variant="secondary" size="sm" full={false} onPress={addArea} style={styles.addArea} />
      </Row>

      <Heading style={styles.heading}>Delivery charge</Heading>
      <Segmented
        options={[{ value: 'free', label: 'Free delivery' }, { value: 'flat', label: 'Fixed charge' }]}
        value={answers.charge}
        onChange={set('charge')}
      />
      {answers.charge === 'flat' ? (
        <Row gap={space.sm} align="flex-start" style={styles.money}>
          <Field
            label="Charge per order"
            prefix="₹"
            placeholder="30"
            value={answers.fee}
            onChangeText={set('fee')}
            keyboardType="number-pad"
            maxLength={6}
            error={errors.fee}
            containerStyle={{ flex: 1 }}
          />
          <Field
            label="Free above (optional)"
            prefix="₹"
            placeholder="499"
            value={answers.freeAbove}
            onChangeText={set('freeAbove')}
            keyboardType="number-pad"
            maxLength={7}
            error={errors.freeAbove}
            containerStyle={{ flex: 1 }}
          />
        </Row>
      ) : null}

      <Heading style={styles.heading}>Delivery time</Heading>
      <Segmented
        options={[{ value: 'same_day', label: 'Same day' }, { value: 'next_day', label: 'Next day' }]}
        value={answers.speed}
        onChange={set('speed')}
      />

      <View style={styles.toggles}>
        <Toggle
          label="Pickup from store"
          hint={answers.pickup ? 'Customers can also collect orders from your shop.' : 'Delivery only.'}
          value={answers.pickup}
          onChange={set('pickup')}
        />
        <Toggle
          label="Product returns"
          hint={returns.returnsAllowed ? 'Customers can ask to return an item.' : 'Customers cannot return items.'}
          value={returns.returnsAllowed}
          onChange={setReturns('returnsAllowed')}
        />
        {returns.returnsAllowed ? (
          <Field
            label="Return window (days)"
            placeholder="Days, like 7"
            value={returns.returnWindowDays}
            onChangeText={setReturns('returnWindowDays')}
            keyboardType="number-pad"
            maxLength={3}
            hint={`Between 1 and ${RETURN_WINDOW_MAX_DAYS} days after delivery.`}
            error={errors.returns}
          />
        ) : null}
      </View>
    </StepScreen>
  );
}

const styles = StyleSheet.create({
  heading: { marginTop: space.lg, marginBottom: space.xs },
  intro: { marginBottom: space.md },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, marginBottom: space.md },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: space.md,
    minHeight: 36,
    borderRadius: radius.pill,
    backgroundColor: colors.sunken,
  },
  chipText: { fontSize: 14 },
  addArea: { marginTop: 9 },
  money: { marginTop: space.md },
  toggles: { marginTop: space.lg, gap: space.md },
});
